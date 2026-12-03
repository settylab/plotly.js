# regl-scatter2d 3.3.1, patched for AnnZarro

`bundle.js` is the published `regl-scatter2d@3.3.1/bundle.js` (the package's `main`) with the patches below, each marked `AnnZarro:` in the code. `webpack.config.js` aliases `regl-scatter2d` to it, so scattergl, scatterpolargl and splom (through regl-splom) all use it. `license` is the package's MIT licence.

1. **No fract32 half for float32 data.** The vertex shader adds a low half (`xFract`, `yFract`) to each position, for doubles that a float32 cannot hold. For a value a float32 holds exactly the low half is exactly 0. A `Float32Array` of positions is uploaded as is and the shader reads a constant 0 instead of a second buffer; other positions get the low half computed, and when every value of it is 0 it is not uploaded either. Positions on screen are the same at any zoom. GPU: 16 to 8 bytes a point.
2. **Typed positions are kept as given.** A `Float32Array` or `Float64Array` is no longer copied into a new `Float64Array` (16 bytes a point of memory per trace kept for marker updates).
3. **Selection buffer on demand.** The 1 byte a point buffer for drawing selected points of a clustered group was allocated and uploaded with every positions update. It is now allocated on the first draw with selected points and released when the positions change.
