/* ============================================================
   AVIF encoder worker (module worker)
   ------------------------------------------------------------
   Browsers can display AVIF but none of them can *encode* it
   from a <canvas>: requesting 'image/avif' from canvas.toBlob()
   silently returns a PNG instead. So AVIF output is done by
   libavif compiled to WebAssembly, bundled with this site in
   ./vendor/avif/ (Apache-2.0, see assets/vendor/avif/LICENSE).

   Message in:  { type: 'encode', id, data: ArrayBuffer (RGBA),
                  width, height, quality 0-100 }
                { type: 'warmup' }
   Message out: { type: 'done', id, buffer: ArrayBuffer }
                { type: 'error', id?, error }
                { type: 'ready' }
   ============================================================ */
import initAvifEncoder from './vendor/avif/avif_enc.js';

/* Defaults mirror libavif's option struct as exposed by the
   jsquash build of the codec; every field has to be present. */
const AVIF_DEFAULTS = {
  quality: 60,
  qualityAlpha: -1,
  denoiseLevel: 0,
  tileColsLog2: 0,
  tileRowsLog2: 0,
  speed: 6,
  subsample: 1,
  chromaDeltaQ: false,
  sharpness: 0,
  tune: 0,
  enableSharpYUV: false,
  bitDepth: 8,
  lossless: false
};

let modulePromise = null;

function loadEncoder() {
  if (!modulePromise) {
    modulePromise = (async () => {
      /* self.location is the worker script URL — one resolution step, no import.meta */
      const wasmUrl = new URL('./vendor/avif/avif_enc.wasm', self.location.href);
      const response = await fetch(wasmUrl.href, { credentials: 'same-origin' });
      if (!response.ok) {
        throw new Error('AVIF encoder could not load (' + response.status + ')');
      }
      const wasmBinary = await response.arrayBuffer();
      return initAvifEncoder({ noInitialRun: true, wasmBinary });
    })().catch((error) => {
      modulePromise = null;
      throw error;
    });
  }
  return modulePromise;
}

self.onmessage = async (event) => {
  const msg = event.data || {};

  if (msg.type === 'warmup') {
    try {
      await loadEncoder();
      self.postMessage({ type: 'ready' });
    } catch (error) {
      self.postMessage({
        type: 'error',
        error: (error && error.message) ? error.message : String(error)
      });
    }
    return;
  }

  if (msg.type !== 'encode') return;

  try {
    const encoder = await loadEncoder();
    if (!encoder || typeof encoder.encode !== 'function') {
      throw new Error('AVIF encoder did not initialise');
    }
    const options = Object.assign({}, AVIF_DEFAULTS, {
      quality: Math.max(0, Math.min(100, Math.round(msg.quality))),
      speed: 6
    });
    const output = encoder.encode(
      new Uint8Array(msg.data),
      msg.width | 0,
      msg.height | 0,
      options
    );
    if (!output || !output.length) {
      throw new Error('AVIF encoder returned no data');
    }
    const buffer = output.buffer.slice(output.byteOffset, output.byteOffset + output.byteLength);
    self.postMessage({ type: 'done', id: msg.id, buffer }, [buffer]);
  } catch (error) {
    self.postMessage({
      type: 'error',
      id: msg.id,
      error: (error && error.message) ? error.message : String(error)
    });
  }
};
