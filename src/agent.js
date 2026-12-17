// The model in the browser: onnxruntime-web on its WASM backend, one forward pass per move.
import { legalActions } from "./game.js";

/** The best-scored legal move, or with temperature > 0 one drawn from the softmax of logits / temperature. */
export function chooseMove(logits, lv, temperature = 0, rand = Math.random) {
  const legal = legalActions(lv);
  if (!legal.length) return null;
  const best = legal.reduce((b, a) => (logits[a] > logits[b] ? a : b));
  if (!(temperature > 0)) return best;
  const weights = legal.map((a) => Math.exp((logits[a] - logits[best]) / temperature));
  let u = rand() * weights.reduce((x, y) => x + y);
  for (let i = 0; i < legal.length; i++) if ((u -= weights[i]) < 0) return legal[i];
  return legal.at(-1);
}

export async function loadModel(url) {
  const [ort, wasm, mjs] = await Promise.all([
    import("onnxruntime-web/wasm"),
    import("onnxruntime-web/ort-wasm-simd-threaded.wasm?url"),
    import("onnxruntime-web/ort-wasm-simd-threaded.mjs?url"),
  ]);
  ort.env.wasm.wasmPaths = { wasm: wasm.default, mjs: mjs.default };
  ort.env.wasm.numThreads = 1; // threads need cross-origin isolation, and one is plenty for 433K parameters
  const session = await ort.InferenceSession.create(url, { executionProviders: ["wasm"] });
  return async (grid, h, w) => {
    const out = await session.run({ grid: new ort.Tensor("int64", grid, [1, h, w]) });
    return { logits: Array.from(out.policy.data), movesLeft: out.value.data[0] };
  };
}
