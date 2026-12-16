// Box-pushing rules and the model's grid encoding, same as the Python package.
// A level is { h, w, walls, targets, boxes, player }: cells are row * w + col.

export const ACTIONS = [0, 1, 2, 3]; // up, right, down, left; the opposite of a is (a + 2) % 4
export const CELL = { WALL: 0, FLOOR: 1, TARGET: 2, BOX: 3, BOX_ON_TARGET: 4, PLAYER: 5, PLAYER_ON_TARGET: 6 };

const CHARS = { "#": "wall", ".": "target", $: "box", "*": "boxTarget", "@": "player", "+": "playerTarget" };

export function parseLevels(text) {
  const levels = [];
  let rows = [];
  for (const line of text.split("\n").concat(";")) {
    if (line.startsWith(";") || !line.trim()) {
      if (rows.length) levels.push(parseRows(rows));
      rows = [];
    } else rows.push(line);
  }
  return levels;
}

function parseRows(rows) {
  const h = rows.length, w = Math.max(...rows.map((r) => r.length));
  const lv = { h, w, walls: new Set(), targets: new Set(), boxes: new Set(), player: -1 };
  rows.forEach((row, r) => [...row].forEach((ch, c) => {
    const i = r * w + c, kind = CHARS[ch];
    if (kind === "wall") lv.walls.add(i);
    if (kind === "target" || kind === "boxTarget" || kind === "playerTarget") lv.targets.add(i);
    if (kind === "box" || kind === "boxTarget") lv.boxes.add(i);
    if (kind === "player" || kind === "playerTarget") lv.player = i;
  }));
  return lv;
}

export function render(lv) {
  const out = [];
  for (let r = 0; r < lv.h; r++) {
    let row = "";
    for (let c = 0; c < lv.w; c++) {
      const i = r * lv.w + c, on = lv.targets.has(i);
      row += lv.walls.has(i) ? "#" : i === lv.player ? (on ? "+" : "@") : lv.boxes.has(i) ? (on ? "*" : "$") : on ? "." : " ";
    }
    out.push(row);
  }
  return out.join("\n");
}

/** The level after move a; the same object when the move changes nothing. */
export function step(lv, a) {
  const d = [-lv.w, 1, lv.w, -1][a], ahead = lv.player + d, beyond = ahead + d;
  if (lv.walls.has(ahead)) return lv;
  if (!lv.boxes.has(ahead)) return { ...lv, player: ahead };
  if (lv.walls.has(beyond) || lv.boxes.has(beyond)) return lv;
  const boxes = new Set(lv.boxes);
  boxes.delete(ahead);
  boxes.add(beyond);
  return { ...lv, boxes, player: ahead };
}

export const legalActions = (lv) => ACTIONS.filter((a) => step(lv, a) !== lv);
export const solved = (lv) => [...lv.boxes].every((b) => lv.targets.has(b));
export const key = (lv) => `${lv.player}|${[...lv.boxes].sort((x, y) => x - y).join(",")}`;

/** Cell types as int64, row-major, the model's input. */
export function encode(lv) {
  const g = new BigInt64Array(lv.h * lv.w);
  for (let i = 0; i < g.length; i++) {
    const on = lv.targets.has(i);
    g[i] = BigInt(lv.walls.has(i) ? CELL.WALL : i === lv.player ? (on ? CELL.PLAYER_ON_TARGET : CELL.PLAYER)
      : lv.boxes.has(i) ? (on ? CELL.BOX_ON_TARGET : CELL.BOX) : on ? CELL.TARGET : CELL.FLOOR);
  }
  return g;
}

/** Floor squares from which even a lone box can never be pushed onto a target.
 * Found by pulling a box backwards from every target: a box reaches q from q - d only if the
 * player can stand at q - 2d, so the squares never reached that way are dead. */
export function deadCells(lv) {
  const inside = (i) => i >= 0 && i < lv.h * lv.w;
  const open = (i) => inside(i) && !lv.walls.has(i);
  const live = new Set(lv.targets), todo = [...lv.targets];
  while (todo.length) {
    const q = todo.pop();
    for (const d of [-lv.w, 1, lv.w, -1]) {
      const p = q - d;
      if ((d === 1 || d === -1) && Math.floor(p / lv.w) !== Math.floor(q / lv.w)) continue;
      if ((d === 1 || d === -1) && Math.floor((p - d) / lv.w) !== Math.floor(q / lv.w)) continue;
      if (open(p) && open(p - d) && !live.has(p)) { live.add(p); todo.push(p); }
    }
  }
  const dead = new Set();
  for (let i = 0; i < lv.h * lv.w; i++) if (!lv.walls.has(i) && !live.has(i)) dead.add(i);
  return dead;
}

/** A box that can never move again: blocked both across and along. Along one axis a box is blocked
 * by a wall on either side, by dead squares on both sides, or by a box on either side that is itself
 * frozen, with the boxes already under test counting as walls (the usual freeze-deadlock check). */
function frozen(lv, dead, box, testing = new Set()) {
  testing.add(box);
  const blocked = (d) => {
    const a = box - d, c = box + d;
    if (lv.walls.has(a) || lv.walls.has(c) || testing.has(a) || testing.has(c)) return true;
    if (dead.has(a) && dead.has(c)) return true;
    return [a, c].some((n) => lv.boxes.has(n) && frozen(lv, dead, n, new Set(testing)));
  };
  return blocked(1) && blocked(lv.w);
}

/** The game is lost: a box sits on a dead square, a box off target can never move again, or the
 * player cannot move at all. */
export const failed = (lv, dead) =>
  [...lv.boxes].some((b) => dead.has(b) || (!lv.targets.has(b) && frozen(lv, dead, b))) || legalActions(lv).length === 0;
