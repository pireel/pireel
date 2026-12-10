
import type * as OrtNs from 'onnxruntime-web';
import { studioProviders } from '@pireel/studio-engine/providers';
import { DFN3, dfn3EnhancerWith, type ChunkedEnhancer, type Dfn3Graphs } from './dfn3-dsp';
import { dfn3ModelUrls, ortWasmUrls } from './matte-assets';

export * from './dfn3-dsp';

interface Dfn3Sessions {
  ort: typeof OrtNs;
  enc: OrtNs.InferenceSession;
  erbDec: OrtNs.InferenceSession;
  dfDec: OrtNs.InferenceSession;
}

let sessionsPromise: Promise<Dfn3Sessions> | null = null;

export interface Dfn3ModelSources {
  enc: string | Uint8Array;
  erbDec: string | Uint8Array;
  dfDec: string | Uint8Array;
}

function webGraphs({ ort, enc, erbDec, dfDec }: Dfn3Sessions): Dfn3Graphs {
  const { erbBands, dfBins } = DFN3;
  return async (erb, spec, frames) => {
    const encOut = await enc.run({
      feat_erb: new ort.Tensor('float32', erb, [1, 1, frames, erbBands]),
      feat_spec: new ort.Tensor('float32', spec, [1, 2, frames, dfBins]),
    });
    const [maskOut, dfOut] = await Promise.all([
      erbDec.run({ emb: encOut.emb!, e3: encOut.e3!, e2: encOut.e2!, e1: encOut.e1!, e0: encOut.e0! }),
      dfDec.run({ emb: encOut.emb!, c0: encOut.c0! }),
    ]);
    return { mask: maskOut.m!.data as Float32Array, coefs: dfOut.coefs!.data as Float32Array };
  };
}

function hostGraphs(host: NonNullable<ReturnType<typeof studioProviders>['denoiseModel']>): Dfn3Graphs {
  let web: Promise<Dfn3Graphs> | null = null;
  return async (erb, spec, frames) => {
    if (!web) {
      const out = await host(erb, spec, frames).catch((error: unknown) => {
        console.warn('[studio/denoise] the host could not run the model, running it here', error);
        return null;
      });
      if (out) return out;
      web = loadSessions().then(webGraphs);
    }
    return (await web)(erb, spec, frames);
  };
}

function loadSessions(sources?: Dfn3ModelSources): Promise<Dfn3Sessions> {
  if (sessionsPromise && !sources) return sessionsPromise;
  const p = (async () => {
    const ort = await import('onnxruntime-web');
    if (!sources) {
      const u = ortWasmUrls(ort.env.versions?.web);
      ort.env.wasm.wasmPaths = { wasm: u.wasm, mjs: u.mjs };
    }
    const urls = sources ?? dfn3ModelUrls();
    const options: OrtNs.InferenceSession.SessionOptions = { executionProviders: ['wasm'], graphOptimizationLevel: 'all' };
    const create = (source: string | Uint8Array) => (typeof source === 'string'
      ? ort.InferenceSession.create(source, options)
      : ort.InferenceSession.create(source, options));
    const [enc, erbDec, dfDec] = await Promise.all([create(urls.enc), create(urls.erbDec), create(urls.dfDec)]);
    return { ort, enc, erbDec, dfDec };
  })();
  if (!sources) {
    sessionsPromise = p;
    p.catch(() => {
      if (sessionsPromise === p) sessionsPromise = null;
    });
  }
  return p;
}


export async function dfn3Enhancer(
  total: number,
  write: (samples: Float32Array) => void | Promise<void>,
  onProgress?: (fraction: number) => void,
  sources?: Dfn3ModelSources,
): Promise<ChunkedEnhancer> {
  const host = sources ? undefined : studioProviders().denoiseModel;
  const graphs = host ? hostGraphs(host) : webGraphs(await loadSessions(sources));
  return dfn3EnhancerWith(graphs)(total, write, onProgress);
}

export async function dfn3Enhance(dry: Float32Array, onProgress?: (fraction: number) => void, sources?: Dfn3ModelSources): Promise<Float32Array> {
  const out = new Float32Array(dry.length);
  let written = 0;
  const enhancer = await dfn3Enhancer(dry.length, (samples) => { out.set(samples, written); written += samples.length; }, onProgress, sources);
  await enhancer.push(dry);
  await enhancer.finish();
  return out;
}
