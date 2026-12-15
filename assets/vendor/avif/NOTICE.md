# Vendored AVIF encoder

`avif_enc.js` and `avif_enc.wasm` are the single-threaded libavif encoder from
**jSquash 2.1.1** (`@jsquash/avif`), which repackages the codec used by the
Squoosh app.

- Upstream package: https://www.npmjs.com/package/@jsquash/avif (Apache-2.0)
- Codec: libavif 1.0.1 — https://github.com/AOMediaCodec/libavif (BSD-2-Clause, AOMedia Project)
- Build: Emscripten, MODULARIZE + EXPORT_ES6, single-threaded (`avif_enc.wasm`, ~3.4 MB)

Only the files needed by `assets/avif-worker.js` are vendored; the decoder and
the multi-threaded variant were removed to keep the site small. The licence text
shipped with the package is kept verbatim as `LICENSE`.

Why it is here: browsers can display AVIF but no browser can *encode* AVIF from
a canvas — requesting `image/avif` from `canvas.toBlob()` silently returns a PNG.
Using this encoder is the only way the "convert to AVIF" pages can honestly do
what their titles say.

The worker loads the wasm bytes itself and hands them to the Emscripten module
as `wasmBinary`, so no `import.meta`-relative fetch is performed inside the
glue code and the encoder works from any static host.
