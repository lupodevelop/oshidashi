import { expect, test } from "vitest";
import fc from "fast-check";
import { chooseMove } from "./agent.js";
import { ACTIONS, key, legalActions, parseLevels, step } from "./game.js";

const [ROOM] = parseLevels(`
#######
#     #
# @$ .#
#     #
#######
`);

const logits = fc.array(fc.float({ min: -10, max: 10, noNaN: true }), { minLength: 4, maxLength: 4 });

test("the move is the best-scored legal move whose result was not seen before", () => {
  fc.assert(fc.property(logits, fc.subarray(ACTIONS), (l, seenMoves) => {
    const seen = new Set(seenMoves.map((a) => key(step(ROOM, a))));
    const fresh = legalActions(ROOM).filter((a) => !seen.has(key(step(ROOM, a))));
    const pool = fresh.length ? fresh : legalActions(ROOM);
    const a = chooseMove(l, ROOM, seen);
    expect(pool).toContain(a);
    for (const b of pool) expect(l[a]).toBeGreaterThanOrEqual(l[b]);
  }));
});

test("with a temperature the move is drawn from the same pool, and every pooled move can come up", () => {
  fc.assert(fc.property(logits, fc.subarray(ACTIONS), fc.double({ min: 0, max: 0.999999, noNaN: true }), (l, seenMoves, u) => {
    const seen = new Set(seenMoves.map((a) => key(step(ROOM, a))));
    const fresh = legalActions(ROOM).filter((a) => !seen.has(key(step(ROOM, a))));
    const pool = fresh.length ? fresh : legalActions(ROOM);
    expect(pool).toContain(chooseMove(l, ROOM, seen, 1, () => u));
  }));
  const flat = [0, 0, 0, 0], drawn = new Set();
  for (let u = 0; u < 1; u += 0.05) drawn.add(chooseMove(flat, ROOM, new Set(), 1, () => u));
  expect([...drawn].sort()).toEqual(legalActions(ROOM));
});
