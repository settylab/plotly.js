# AnnZarro changes to plotly.js

This branch (`annzarro/v2.35.3`) is upstream plotly.js `v2.35.3` (commit `0c13c691e`) plus the commits
listed here, and nothing else. Every change to Plotly's source that [AnnZarro](https://github.com/settylab/annzarro)
ships is a commit on this branch with a row in the table below. Git history is never rewritten on this
branch; AnnZarro pins an exact commit.

## Source changes

| Change | Files | Why | Commit | Upstream |
|---|---|---|---|---|
| No full recalc on a range change in a constraint group of regl traces with fixed ranges | `src/plot_api/plot_api.js`; tests in `test/jasmine/tests/plot_api_test.js`, `gl2d_plot_interact_test.js` | With Equal aspect (`scaleanchor`), `_relayout` forced `flags.calc` on every range change, so every pan or zoom rebuilt the calc data of every trace and uploaded every point again. Measured on a standalone page with 5M points: 177 ms per relayout and 170 MB uploaded, against 48 ms and 85 MB without a constraint. With the change the constraint is enforced from the axes alone (the aspect ratio stays exact) and the recalc is kept for any non-regl trace and for any autoranging axis in the group. | `03f38aa97` | Could be proposed. Small, self-contained, with tests. The same code is in v4.3.1. |
| No WebGL context for the focus layer of a 2D graph | `src/lib/prepare_regl.js`, `src/traces/scattergl/plot.js` | plotly.js makes one regl (one WebGL context) per gl canvas except the pick layer, so two per 2D graph. The focus layer's only user is the selection drawing of scattergl (`select2d`), which AnnZarro never uses. Safari allows about 16 live contexts and counts a released one until garbage collection, so plots lost their contexts after a few panels were opened and closed. Now one context per graph; `select2d`, if used, draws on the context layer. | `cf621f6b5` | Unlikely. Selection then shares the context layer, which upstream may not want as a default. Could become an opt-in config option if proposed. |
| Skip the unused glyph outline vertices of scatter3d markers | `stackgl_modules/index.js` (gl-scatter3d `update`) | gl-scatter3d allocated and uploaded the outline (line) vertices of every marker glyph even when `marker.line.width` is 0 and they are never drawn. A circle marker is 60 triangle vertices plus 44 outline vertices (measured), so this drops 42 per cent of the vertex buffer of a marker without outline (about 2.4 KB instead of 4.2 KB per point). | `baa7856c8` | Not proposed yet. |
| Circle markers of scatter3d drawn as 1-vertex point-sprite discs, `scene.markerrender` (`auto` default, `disc`, `glyph`) | `stackgl_modules/index.js` (gl-scatter3d), `src/plots/gl3d/layout/layout_attributes.js`, `defaults.js`, `src/traces/scatter3d/convert.js` | A circle glyph is about 104 vertices per point, so 1M points are 104M vertices per pass and about 4 GB of vertex buffers, and 20M cannot load. A disc is one vertex with a round cutout in the fragment shader (circle and circle-open, with the marker outline as an edge ring). Falls back to glyphs for other symbols, axis projections, marker angle, perspective sizing or a size above the GPU point-size limit. Measured on Apple M3 Max (ANGLE Metal), 800x600, transparent markers, no OIT: 1M points 25.7 ms with glyphs and 7.7 ms with discs, 5M points 160 ms and 33 ms; 20M points load and draw in 135 ms (glyphs: not loadable). Edge pixels differ from the glyph by about 1 px; the opaque pass uses a hard alpha-1 edge. Soft edges via alpha-to-coverage are to be finalised. `markerrender: 'glyph'` with `oit: 'off'` is byte-identical to the base build on six scenes. | `098acf143`, `3214db689`, `928caa05c`, `b94407404` | Not proposed yet. |
| Order independent transparency for scatter3d (design D16): `scene.oit` (`auto` default, `off`, `D8`, `D16`, `D2-8`, `D2-16`), `getOITStatus()`, `plotly_oitstatus` | `stackgl_modules/index.js` (gl-plot3d render loop, gl-scatter3d shaders), `src/plots/gl3d/scene.js`, `layout/layout_attributes.js`, `layout/defaults.js`; tests in `test/jasmine/tests/oit_test.js`; `test/plot-schema.json` | With marker opacity below 1, overlapping points blended in draw order, so the picture depended on the trace order and from the back it was wrong (upstream issue 1267). The transparent branch of the render loop now runs an anchor pass (nearest transparent depth per pixel, MIN blend), an optical-depth pass (tau = -ln(1-alpha) tent-splatted into 16 depth nodes, MRT) and a colour pass (telescoping transmittance weights), then a composite with the exact coverage 1 - exp(-sum tau). No sorting, no CPU work per rotation, no point-count cutoff. The acceptance pair (red at z=+0.5, blue at z=-0.5, size 60, orthographic, opacity 0.3, 0.5, 0.8, both eyes) gives (201,125,179), (192,64,128), (214,10,51) and the mirrored values within 1 unit; today it is blue over red from both sides. Error against a CPU-sorted reference (mean/p99 absolute RGB, covered pixels): dense200k a=0.5 2.0/13 (today 28/131), two colours in 2 per cent depth bands 2.4/12 (today 29/130). Frame time, 800x600, disc markers: 1M points 42 ms (no OIT 7.7 ms), 5M 228 ms, 20M 936 ms; on glyphs 1M is 98 ms. Memory is constant in the point count: new render targets 19 MB at 800x600 and 590 MB at 5120x2880 (the float colour and depth buffers of today's accumulation buffer are shared); D8 needs 354 MB there. A functional 2x2 render-and-blend probe picks the tier: RGBA32F with MRT (tier 1), RGBA16F (2), no MRT with extra tau passes (3), else today's pass (4, pixels identical to `oit: 'off'`), also at run time if an allocation fails. `getOITStatus()` returns `{mode, tier, reason, format, mrt, nodes, passes, mixed}`. Opaque-only scenes never enter the new code. The strict build adds no `eval` or `Function`; checked under a content security policy of `script-src 'self'`. | `546f3264d`, `0ce40c185`, `a81b93ccd`, `b94407404`, `432792e7b`, `0e1be762a`, `8d66028ad` | Not proposed yet (upstream default would be `off`). |
| scatter3d trace attribute `alwaysontop` (default false) | `src/traces/scatter3d/attributes.js`, `defaults.js`, `convert.js`, `stackgl_modules/index.js` | A marker of a trace with `alwaysontop` is skipped by the opaque, depth and transparent passes and drawn last, over the OIT or legacy composite, without depth test and in trace order; it stays pickable. AnnZarro uses it for the focus ring, which transparent cloud points in front otherwise hide (on a 200k cloud at opacity 0.5 only 12 per cent of the ring pixels showed the ring colour; with the attribute all of them do, and the cloud outside the ring footprint is unchanged, 0 of 478k pixels differ). | `83b109ac3` | Not proposed yet. |

## Build settings AnnZarro uses

These are not source changes, but they decide what ships, so they are recorded here.

- **Strict build** (`tasks/custom_bundle.js --strict true`). regl's shader programs are precompiled
  (`src/generated/regl-codegen`), so the bundle never calls `Function` and the page needs no
  `'unsafe-eval'` in its content security policy. This is upstream's own option; no fork change is needed.
  Without it the plots draw nothing under that policy. The bundle is about 12 per cent larger.
- **Partial bundle** (`--traces scatter,scattergl,scatter3d,mesh3d,heatmap,bar,pie,contour --transforms none`).
  These are the trace types AnnZarro creates. The list lives in the build script; add a trace type there
  when AnnZarro starts to draw one.
- **Where the build lives.** `scripts/build-plotly-bundle.sh` in [settylab/annzarro](https://github.com/settylab/annzarro).
  It clones this branch at a pinned commit, runs `npm ci --ignore-scripts`, builds the bundle and
  (with `--check`) compares it with the committed `scripts/plotly/plotly-2.35.3-annzarro.min.js`.

## How to add a change

1. Commit it on `annzarro/v2.35.3` (a new commit on top; no rebase, no force-push). The message says what
   changes and why, with the measured effect or the failure it fixes. Add or update a jasmine test where
   the code has one.
2. Add a row to the table above: files, reason, commit, upstream status.
3. In AnnZarro, set `FORK_COMMIT` in `scripts/build-plotly-bundle.sh` to the new head, run the script
   (then `--check`), commit the rebuilt bundle with its new hash in `scripts/vendor-assets.json`, and
   say so in the changelog if users see it.
