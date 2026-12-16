import { describe, expect, test } from "vitest";
import fc from "fast-check";
import { ACTIONS, CELL, deadCells, encode, failed, key, legalActions, parseLevels, render, solved, step } from "./game.js";

// A walled room with random inner walls, `boxes` boxes and as many targets, and a player.
const levels = (maxBoxes = 3, maxSize = 10) =>
  fc
    .record({ h: fc.integer({ min: 4, max: maxSize }), w: fc.integer({ min: 4, max: maxSize }), seed: fc.integer(), boxes: fc.integer({ min: 1, max: maxBoxes }) })
    .map(({ h, w, seed, boxes }) => {
      let s = seed >>> 0;
      const rand = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
      const inner = [];
      for (let r = 1; r < h - 1; r++) for (let c = 1; c < w - 1; c++) inner.push(r * w + c);
      for (let i = inner.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [inner[i], inner[j]] = [inner[j], inner[i]]; }
      const k = Math.min(boxes, Math.floor((inner.length - 1) / 2));
      const walls = new Set();
      for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) if (r === 0 || c === 0 || r === h - 1 || c === w - 1) walls.add(r * w + c);
      const free = inner.slice(2 * k + 1);
      for (const cell of free) if (rand() < 0.2) walls.add(cell);
      return { h, w, walls, targets: new Set(inner.slice(0, k)), boxes: new Set(inner.slice(k, 2 * k)), player: inner[2 * k] };
    });

const delta = (lv, a) => [-lv.w, 1, lv.w, -1][a];
const open = (lv, cell, boxes) => !lv.walls.has(cell) && !boxes.has(cell);

describe("rules", () => {
  test("render then parse gives the same level", () => {
    fc.assert(fc.property(levels(), (lv) => {
      const [back] = parseLevels(render(lv));
      expect(back).toEqual(lv);
    }));
  });

  test("a move goes to an open cell, pushes a box into an open cell, or does nothing", () => {
    fc.assert(fc.property(levels(), fc.constantFrom(...ACTIONS), (lv, a) => {
      const d = delta(lv, a), ahead = lv.player + d, beyond = ahead + d;
      const next = step(lv, a);
      if (open(lv, ahead, lv.boxes)) {
        expect(next.player).toBe(ahead);
        expect(next.boxes).toEqual(lv.boxes);
      } else if (lv.boxes.has(ahead) && open(lv, beyond, lv.boxes)) {
        expect(next.player).toBe(ahead);
        expect(next.boxes).toEqual(new Set([...lv.boxes].filter((b) => b !== ahead).concat(beyond)));
      } else {
        expect(next).toBe(lv);
      }
      expect(next.walls).toBe(lv.walls);
      expect(next.targets).toBe(lv.targets);
    }));
  });

  test("a walk without a push is undone by the opposite move", () => {
    fc.assert(fc.property(levels(), fc.constantFrom(...ACTIONS), (lv, a) => {
      const next = step(lv, a);
      if (next !== lv && next.boxes === lv.boxes) expect(step(next, (a + 2) % 4).player).toBe(lv.player);
    }));
  });

  test("legal actions are exactly the moves that change the state", () => {
    fc.assert(fc.property(levels(), (lv) => {
      expect(legalActions(lv)).toEqual(ACTIONS.filter((a) => step(lv, a) !== lv));
    }));
  });

  test("solved exactly when every box is on a target", () => {
    fc.assert(fc.property(levels(), fc.boolean(), (lv, cover) => {
      const level = cover ? { ...lv, boxes: new Set(lv.targets) } : lv;
      expect(solved(level)).toBe([...level.boxes].every((b) => level.targets.has(b)));
    }));
  });

  test("encode writes one cell type per square, matching walls, targets, boxes and player", () => {
    fc.assert(fc.property(levels(), (lv) => {
      const g = encode(lv);
      expect(g.length).toBe(lv.h * lv.w);
      for (let i = 0; i < g.length; i++) {
        const t = Number(g[i]);
        const on = lv.targets.has(i);
        if (lv.walls.has(i)) expect(t).toBe(CELL.WALL);
        else if (i === lv.player) expect(t).toBe(on ? CELL.PLAYER_ON_TARGET : CELL.PLAYER);
        else if (lv.boxes.has(i)) expect(t).toBe(on ? CELL.BOX_ON_TARGET : CELL.BOX);
        else expect(t).toBe(on ? CELL.TARGET : CELL.FLOOR);
      }
    }));
  });
});

// Exhaustive search over every reachable state.
function canSolveAlone(lv) {
  const start = { ...lv }, todo = [start], seen = new Set([key(start)]);
  while (todo.length) {
    const s = todo.pop();
    if (solved(s)) return true;
    for (const a of ACTIONS) {
      const n = step(s, a);
      if (!seen.has(key(n))) { seen.add(key(n)); todo.push(n); }
    }
  }
  return false;
}

describe("dead squares", () => {
  test("a lone box on a dead square can never reach a target", () => {
    fc.assert(fc.property(levels(1), (lv) => {
      const dead = deadCells(lv);
      for (const cell of dead) {
        if (cell === lv.player) continue;
        expect(canSolveAlone({ ...lv, boxes: new Set([cell]) })).toBe(false);
      }
    }), { numRuns: 60 });
  });

  test("targets are never dead and walls are not listed", () => {
    fc.assert(fc.property(levels(), (lv) => {
      const dead = deadCells(lv);
      for (const t of lv.targets) expect(dead.has(t)).toBe(false);
      for (const w of lv.walls) expect(dead.has(w)).toBe(false);
    }));
  });

  test("a floor corner without a target is dead", () => {
    fc.assert(fc.property(levels(), (lv) => {
      const dead = deadCells(lv);
      for (let i = 0; i < lv.h * lv.w; i++) {
        if (lv.walls.has(i) || lv.targets.has(i)) continue;
        const wall = (d) => lv.walls.has(i + d);
        const corner = (wall(-lv.w) || wall(lv.w)) && (wall(-1) || wall(1));
        if (corner) expect(dead.has(i)).toBe(true);
      }
    }));
  });

  test("failed whenever a box sits on a dead square or no move is left", () => {
    fc.assert(fc.property(levels(), (lv) => {
      const dead = deadCells(lv);
      if ([...lv.boxes].some((b) => dead.has(b)) || legalActions(lv).length === 0) expect(failed(lv, dead)).toBe(true);
    }));
  });
});

describe("frozen boxes", () => {
  test("whenever a game is called failed, no sequence of moves solves it", () => {
    fc.assert(fc.property(levels(2, 7), fc.array(fc.constantFrom(...ACTIONS), { maxLength: 30 }), (start, moves) => {
      const dead = deadCells(start);
      let lv = start;
      for (const a of moves) lv = step(lv, a);
      if (!solved(lv) && failed(lv, dead)) expect(canSolveAlone(lv)).toBe(false);
    }), { numRuns: Number(process.env.FC_RUNS ?? 300) });
  });

  test("two boxes side by side against a wall, one off target, is a failed game", () => {
    const [free] = parseLevels(`
#######
#  @  #
#   * #
# $ . #
#######
`);
    expect(failed(free, deadCells(free))).toBe(false);
    const [stuck] = parseLevels(`
#######
#  @  #
#     #
# *$. #
#######
`);
    expect(failed(stuck, deadCells(stuck))).toBe(true);
  });

  test("a box held in a corridor by a box parked on a target is a failed game", () => {
    const [lv] = parseLevels(`
#####
#  .#
#@#*#
# #$#
#   #
#####
`);
    expect(failed(lv, deadCells(lv))).toBe(true);
  });
});
