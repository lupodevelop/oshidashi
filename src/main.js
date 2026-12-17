// The race: you and the model play the same puzzle at the same time. A failed attempt (a box on a
// dead square, no move left, or the model's move budget spent) restarts from the beginning, for
// either side, until one of you solves it: that one wins and the race ends.
import { chooseMove, loadModel } from "./agent.js";
import { deadCells, encode, failed, key, parseLevels, solved, step } from "./game.js";
import { Board } from "./scene.js";

const MODEL_MAX_MOVES = 120; // per attempt, as in evaluation
const RETRY_TEMPERATURE = 0.8; // the model's first try is greedy; retries sample so they can differ
const RETRY_PAUSE_MS = 900;
const KEYS = { ArrowUp: 0, KeyW: 0, ArrowRight: 1, KeyD: 1, ArrowDown: 2, KeyS: 2, ArrowLeft: 3, KeyA: 3 };
const base = import.meta.env.BASE_URL;

const $ = (sel, root = document) => root.querySelector(sel);
const status = $("#status");
const startBtn = $("#start");

function side(id) {
  const card = $(`#${id}`);
  return {
    card, board: new Board($("canvas", card)), overlay: $("[data-overlay]", card),
    moves: $("[data-moves]", card), time: $("[data-time]", card),
  };
}
const you = side("you");
const bot = side("model");
const think = $("[data-think]", bot.card);

const sets = {};
let setName = "medium", speed = 320, policy = null, version = "v0.2";
const policies = {};
let race = null;

function say(overlay, text) {
  overlay.textContent = text;
  overlay.classList.remove("pop");
  void overlay.offsetWidth; // restart the CSS animation
  if (text) overlay.classList.add("pop");
}

const attempt = (level) => ({ level, history: [level], moves: 0, tries: 1, failed: false });

function show(s, p) {
  s.moves.textContent = `${p.moves} move${p.moves === 1 ? "" : "s"}${p.tries > 1 ? ` · try ${p.tries}` : ""}`;
}

function pickLevel() {
  if (race) clearTimeout(race.countdown);
  const pool = sets[setName];
  const level = pool[Math.floor(Math.random() * pool.length)];
  race = { level, dead: deadCells(level), start: null, over: false, countdown: null, you: attempt(level), bot: attempt(level) };
  for (const s of [you, bot]) {
    s.board.setLevel(level);
    s.card.classList.remove("winner");
    say(s.overlay, "");
    s.time.textContent = "0.0 s";
  }
  show(you, race.you);
  show(bot, race.bot);
  think.textContent = "Oshi's guess: – moves to go";
  if (policy) status.textContent = `Puzzle ready (${setName}). Press Start, or Enter.`;
}

function win(who) {
  if (race.over) return;
  race.over = true;
  race.end = performance.now();
  const [w, l, p] = who === "you" ? [you, bot, race.you] : [bot, you, race.bot];
  w.card.classList.add("winner");
  w.board.celebrate("WIN!");
  say(l.overlay, "Lose");
  const secs = ((race.end - race.start) / 1000).toFixed(1);
  const tries = p.tries > 1 ? ` on try ${p.tries}` : "";
  status.textContent = who === "you"
    ? `You win: ${secs} s, ${p.moves} moves${tries}. New puzzle?`
    : `Oshi wins: ${secs} s, ${p.moves} moves${tries}. New puzzle?`;
  if (who === "you") think.textContent = "Lost this one";
  else think.textContent = `Solved in ${p.moves} moves${tries}`;
}

function retry(s, p) {
  p.level = race.level;
  p.history = [race.level];
  p.moves = 0;
  p.tries++;
  p.failed = false;
  s.board.setLevel(race.level);
  say(s.overlay, "");
  show(s, p);
}

function start() {
  if (!policy || race.countdown || race.start) return;
  let n = 3;
  const tick = () => {
    if (n) {
      for (const s of [you, bot]) say(s.overlay, String(n));
      n--;
      race.countdown = setTimeout(tick, 600);
      return;
    }
    for (const s of [you, bot]) say(s.overlay, "");
    race.countdown = null;
    race.start = performance.now();
    status.textContent = "Go!";
    botLoop(race);
    clock(race);
  };
  tick();
}

function clock(r) {
  if (r !== race) return;
  const secs = `${(((r.end ?? performance.now()) - r.start) / 1000).toFixed(1)} s`;
  you.time.textContent = bot.time.textContent = secs;
  if (!r.over) requestAnimationFrame(() => clock(r));
}

const live = (r) => r === race && !r.over;
const pause = (ms) => new Promise((ok) => setTimeout(ok, ms));

async function botLoop(r) {
  const p = r.bot;
  while (live(r)) {
    const seen = new Set([key(p.level)]);
    const temperature = p.tries > 1 ? RETRY_TEMPERATURE : 0;
    let outcome = null;
    while (live(r) && !outcome) {
      const t0 = performance.now();
      const { logits, movesLeft } = await policy(encode(p.level), p.level.h, p.level.w);
      if (!live(r)) return;
      think.textContent = `Oshi's guess: about ${Math.max(1, Math.round(movesLeft))} moves to go`;
      const a = chooseMove(logits, p.level, seen, temperature);
      if (a === null) { outcome = "fail"; break; }
      const next = step(p.level, a);
      bot.board.move(p.level, next, a);
      p.level = next;
      p.moves++;
      seen.add(key(next));
      show(bot, p);
      if (solved(next)) outcome = "win";
      else if (failed(next, r.dead) || p.moves >= MODEL_MAX_MOVES) outcome = "fail";
      else await pause(Math.max(0, speed - (performance.now() - t0)));
    }
    if (!live(r)) return;
    if (outcome === "win") return win("bot");
    say(bot.overlay, "Fail");
    think.textContent = `Failed after ${p.moves} moves, retrying`;
    await pause(RETRY_PAUSE_MS);
    if (!live(r)) return;
    retry(bot, p);
  }
}

function humanMove(a) {
  const p = race?.you;
  if (!p || !race.start || !live(race) || p.failed) return;
  const next = step(p.level, a);
  if (next === p.level) return;
  you.board.move(p.level, next, a);
  p.level = next;
  p.history.push(next);
  p.moves++;
  show(you, p);
  if (solved(next)) return win("you");
  if (failed(next, race.dead)) {
    p.failed = true;
    say(you.overlay, "Fail");
    status.textContent = "Stuck: press R (or tap your board) to try again, or Z to undo.";
  }
}

function undo() {
  const p = race?.you;
  if (!p || !race.start || !live(race) || p.history.length < 2) return;
  p.history.pop();
  p.level = p.history.at(-1);
  p.moves++; // an undo still costs a move
  p.failed = false;
  say(you.overlay, "");
  you.board.setLevel(p.level);
  show(you, p);
}

function restartYours() {
  if (!race?.start || !live(race)) return;
  retry(you, race.you);
  status.textContent = "Go!";
}

document.addEventListener("keydown", (e) => {
  if (e.code in KEYS) { e.preventDefault(); humanMove(KEYS[e.code]); }
  else if (e.code === "KeyZ") undo();
  else if (e.code === "KeyR") restartYours();
  else if (e.code === "Enter") start();
});

let touch = null;
const stage = $(".stage", you.card);
stage.addEventListener("pointerdown", (e) => { touch = [e.clientX, e.clientY]; });
stage.addEventListener("pointerup", (e) => {
  if (!touch) return;
  const dx = e.clientX - touch[0], dy = e.clientY - touch[1];
  touch = null;
  if (Math.max(Math.abs(dx), Math.abs(dy)) < 24) {
    if (race?.you.failed) restartYours();
    return;
  }
  humanMove(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 1 : 3) : dy > 0 ? 2 : 0);
});

function toggle(attr, onPick) {
  const chips = document.querySelectorAll(`[data-${attr}]`);
  for (const chip of chips) chip.addEventListener("click", () => {
    for (const c of chips) c.setAttribute("aria-pressed", String(c === chip));
    onPick(chip.dataset[attr]);
  });
}
toggle("set", (v) => { setName = v; pickLevel(); });
toggle("speed", (v) => { speed = Number(v); });
toggle("version", (v) => { version = v; useModel(); });
$("#next").addEventListener("click", pickLevel);
startBtn.addEventListener("click", start);

async function boot() {
  const [medium, hard] = await Promise.all(["medium", "hard"].map((n) => fetch(`${base}levels/${n}.txt`).then((r) => r.text())));
  sets.medium = parseLevels(medium);
  sets.hard = parseLevels(hard);
  await useModel();
}

// Switching version starts a new puzzle, so one race never mixes two models.
async function useModel() {
  const v = version;
  policy = null;
  startBtn.disabled = true;
  startBtn.textContent = "Loading model…";
  pickLevel();
  document.querySelector("[data-who]").textContent = `Oshi ${v}`;
  try {
    policies[v] ??= loadModel(`${base}models/oshi-${v}.onnx`);
    const loaded = await policies[v];
    if (v !== version) return;
    policy = loaded;
    startBtn.disabled = false;
    startBtn.textContent = "Start";
    status.textContent = `Puzzle ready (${setName}, Oshi ${v}). Press Start, or Enter.`;
  } catch (err) {
    delete policies[v];
    status.textContent = `Could not load the model: ${err.message}`;
  }
}
boot();
