export const ORT_ASSET_REV = '1.27.0';

let matteBase = '';

export function setMatteAssetBase(base: string): void {
  matteBase = base.replace(/\/+$/, '');
}

const base = () => matteBase || (typeof location !== 'undefined' ? location.origin : '');

let modelBase = '';

export function setModelAssetBase(base: string): void {
  modelBase = base.replace(/\/+$/, '');
}

const models = () => modelBase || base();

export const DFN3_MODEL_REV = '1';
export const dfn3ModelUrls = () => ({
  enc: `${models()}/models/dfn3/enc.onnx?v=${DFN3_MODEL_REV}`,
  erbDec: `${models()}/models/dfn3/erb_dec.onnx?v=${DFN3_MODEL_REV}`,
  dfDec: `${models()}/models/dfn3/df_dec.onnx?v=${DFN3_MODEL_REV}`,
});

export const FRAME_SEARCH_MODEL = 'siglip2-b16';
export const FRAME_SEARCH_REV = '1';
export const frameSearchUrls = () => ({
  image: `${models()}/models/siglip2/b16/image.onnx?v=${FRAME_SEARCH_REV}`,
  text: `${models()}/models/siglip2/b16/text.onnx?v=${FRAME_SEARCH_REV}`,
  vocab: `${models()}/models/siglip2/b16/vocab.json?v=${FRAME_SEARCH_REV}`,
  config: `${models()}/models/siglip2/b16/config.json?v=${FRAME_SEARCH_REV}`,
});

export const ortWasmUrls = (rev: string = ORT_ASSET_REV) => ({
  wasm: `${base()}/ort/ort-wasm-simd-threaded.jsep.wasm?v=${rev}`,
  mjs: `${base()}/ort/ort-wasm-simd-threaded.jsep.mjs?v=${rev}`,
});
