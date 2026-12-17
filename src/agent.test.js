import { expect, test } from "vitest";
import fc from "fast-check";
import { chooseMove } from "./agent.js";
import { legalActions, parseLevels } from "./game.js";

const [ROOM] = parseLevels(`
#######
#     #
# @$ .#
#     #
#######
`);

const logits = fc.array(fc.float({ min: -10, max: 10, noNaN: true }), { minLength: 4, maxLength: 4 });

test("the move is the best-scored legal move", () => {
  fc.assert(fc.property(logits, (l) => {
    const a = chooseMove(l, ROOM);
    expect(legalActions(ROOM)).toContain(a);
    for (const b of legalActions(ROOM)) expect(l[a]).toBeGreaterThanOrEqual(l[b]);
  }));
});

test("with a temperature the move is a legal one, and every legal move can come up", () => {
  fc.assert(fc.property(logits, fc.double({ min: 0, max: 0.999999, noNaN: true }), (l, u) => {
    expect(legalActions(ROOM)).toContain(chooseMove(l, ROOM, 1, () => u));
  }));
  const flat = [0, 0, 0, 0], drawn = new Set();
  for (let u = 0; u < 1; u += 0.05) drawn.add(chooseMove(flat, ROOM, 1, () => u));
  expect([...drawn].sort()).toEqual(legalActions(ROOM));
});
