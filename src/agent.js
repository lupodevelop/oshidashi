// The model in the browser: onnxruntime-web on its WASM backend, one forward pass per move.
import { key, legalActions, step } from "./game.js";

/** A legal move, skipping moves back into a state already visited when another exists: the
 * best-scored one, or with temperature > 0 one drawn from the softmax of logits / temperature. */
export function chooseMove(logits, lv, seen, temperature = 0, rand = Math.random) {
  const legal = legalActions(lv);
  if (!legal.length) return null;
  const fresh = legal.filter((a) => !seen.has(key(step(lv, a))));
  const pool = fresh.length ? fresh : legal;
  const best = pool.reduce((b, a) => (logits[a] > logits[b] ? a : b));
  if (!(temperature > 0)) return best;
  const weights = pool.map((a) => Math.exp((logits[a] - logits[best]) / temperature));
  let u = rand() * weights.reduce((x, y) => x + y);
  for (let i = 0; i < pool.length; i++) if ((u -= weights[i]) < 0) return pool[i];
  return pool.at(-1);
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
