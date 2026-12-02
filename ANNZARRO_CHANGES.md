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
