const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const PAGE_GAME_VERSION = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8")
  .match(/<script src="game\.js\?v=(\d+)"><\/script>/)[1];
// Black Squares is hidden in production but its code is kept, so tests enable it unless told otherwise.
function startGame(search, store = new Map(), { blackSquares = false, firstVisit = false, clock = null, previewStore = new Map(), pageVersion = PAGE_GAME_VERSION, globals = {}, app = false, windowProps = {}, baseUrl = "https://example.test/" } = {}) {
  class Element {
    constructor() {
      this.style = { setProperty(name, value) { this[name] = String(value); } };
      this.dataset = {};
      this.children = [];
      this.listeners = {};
      this.attributes = {};
      this.hidden = false;
      this.clientWidth = 800;
      this.clientHeight = 750;
      const classes = new Set();
      this.classList = {
        add: (...names) => names.forEach((name) => classes.add(name)),
        remove: (...names) => names.forEach((name) => classes.delete(name)),
        contains: (name) => classes.has(name),
        toggle: (name, force) => {
          const enabled = force === undefined ? !classes.has(name) : force;
          if (enabled) classes.add(name); else classes.delete(name);
          return enabled;
        },
      };
    }
    appendChild(child) { child.parent = this; this.children.push(child); }
    remove() { if (this.parent) this.parent.children = this.parent.children.filter(child => child !== this); }
    setAttribute(name, value) { this.attributes[name] = String(value); }
    getAttribute(name) { return this.attributes[name] ?? null; }
    removeAttribute(name) { delete this.attributes[name]; }
    addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); }
    removeEventListener(type, fn) {
      this.listeners[type] = (this.listeners[type] || []).filter((listener) => listener !== fn);
    }
    dispatch(type, data) {
      for (const listener of this.listeners[type] || []) listener(data);
    }
    getBoundingClientRect() {
      return { left: parseFloat(this.style.left) || 0, top: parseFloat(this.style.top) || 0 };
    }
    focus() {}
  }
  const elements = new Map();
  const documentListeners = {};
  const document = {
    querySelector(selector) {
      if (selector.startsWith("#home") && selector.endsWith("Btn") && selector !== "#homeMenuBtn"
          && !elements.get("#home")?.innerHTML?.includes(`id="${selector.slice(1)}"`)) return null;
      if (!elements.has(selector)) elements.set(selector, new Element());
      return elements.get(selector);
    },
    createElement() { return new Element(); },
    currentScript: { src: new URL(`game.js?v=${pageVersion}`, baseUrl).href },
    documentElement: new Element(),
    head: new Element(),
    cookie: "",
    body: new Element(),
    addEventListener(type, fn) { (documentListeners[type] ||= []).push(fn); },
  };
  document.querySelector("#gameMenu").hidden = true;
  const window = new Element();
  window.confirm = () => true;
  window.dispatchEvent = (event) => window.dispatch(event.type, event);
  if (app) window.Capacitor = {};
  Object.assign(window, windowProps);
  const location = new URL(`${baseUrl}${search}`);
  location.replace = (url) => { location.href = String(url); };
  const history = {
    replaceState(_state, _title, url) {
      location.href = String(url);
    },
  };
  const localStorage = {
    getItem: (key) => store.has(key) ? store.get(key) : null,
    setItem: (key, value) => store.set(key, value),
    removeItem: (key) => store.delete(key),
  };
  window.localStorage = localStorage;
  window.sessionStorage = {
    getItem: (key) => previewStore.has(key) ? previewStore.get(key) : null,
    setItem: (key, value) => previewStore.set(key, value),
    removeItem: (key) => previewStore.delete(key),
  };
  let shared;
  let now = 1000, frame;
  const timeouts = [];
  const context = vm.createContext({
    window, document, location, history, localStorage, URL, URLSearchParams, Event, crypto: require("node:crypto").webcrypto,
    Date: clock ? class extends Date {
      constructor(...args) { super(...(args.length ? args : [clock.now])); }
      static now() { return clock.now; }
    } : Date,
    navigator: { clipboard: { writeText: async (text) => { shared = text; } } },
    performance: { now: () => now },
    requestAnimationFrame: (fn) => { frame = fn; return 1; }, cancelAnimationFrame() { frame = null; },
    setTimeout: (fn, delay) => { timeouts.push({ fn, delay }); return timeouts.length; },
    clearTimeout() {}, console, ...globals,
  });
  const scripts = ["puzzle.js", "game.js"];
  if (app) scripts.unshift("mobile/app-shim.js");
  for (const file of scripts) {
    if (file === "game.js") window.SQUAROKU_PUZZLE.blackSquares = blackSquares;
    vm.runInContext(fs.readFileSync(path.join(__dirname, "..", file), "utf8"), context, { filename: file });
  }
  const click = (id) => document.querySelector(id).onclick();
  const move = (piece, row, col) => {
    const game = window.__squaroku;
    const rect = piece.el.getBoundingClientRect();
    const cs = piece.pos ? game.layout.cell : game.layout.tcell;
    const event = (clientX, clientY) => ({
      button: 0, pointerId: 1, pointerType: "mouse", clientX, clientY, preventDefault() {},
    });
    piece.el.dispatch("pointerdown", event(rect.left + cs / 2, rect.top + cs / 2));
    const x = game.layout.gx + (col + 0.5) * game.layout.cell;
    const y = game.layout.gy + (row + 0.5) * game.layout.cell;
    window.dispatch("pointermove", event(x, y));
    window.dispatch("pointerup", event(x, y));
  };
  const tap = (piece) => {
    const rect = piece.el.getBoundingClientRect();
    const event = { button: 0, pointerId: 1, pointerType: "mouse",
      clientX: rect.left + 5, clientY: rect.top + 5, preventDefault() {} };
    piece.el.dispatch("pointerdown", event);
    window.dispatch("pointerup", event);
  };
  if (!firstVisit && document.querySelector("#overlay").classList.contains("show")) click("#okBtn");
  return {
    game: window.__squaroku, window, document, location, localStorage, click, move, tap,
    press: (key) => (documentListeners.keydown || []).forEach((fn) => fn({ key, preventDefault() {} })),
    fire: (type) => (documentListeners[type] || []).forEach((fn) => fn({})),
    advanceTime: (ms) => { now += ms; if (frame) { const fn = frame; frame = null; fn(); } },
    runTimeout: (delay) => timeouts.find((timer) => timer.delay === delay).fn(),
    getShared: () => shared,
  };
}


const touch = (clientX, clientY) => ({
  button: 0, pointerId: 7, pointerType: "touch", clientX, clientY, preventDefault() {},
});

test("portrait phones give the board more space than the three rows of pieces", () => {
  for (const app of [false, true]) {
    const { game, document, window } = startGame("#1", new Map(), { app });
    const play = document.querySelector("#play");
    for (const [width, height] of [[304, 435], [344, 507], [374, 711], [396, 782]]) {
      play.clientWidth = width;
      play.clientHeight = height;
      window.dispatch("resize");
      const { boardTop, boardOuter, slots, slot } = game.layout;
      const tray = document.querySelector("#tray").style;
      assert.ok(boardOuter <= width && boardOuter > parseFloat(tray.width));
      assert.equal(new Set(slots.map(s => s.y)).size, 3);
      assert.ok(slots[0].y - boardTop - boardOuter > 12);
      assert.ok(slot >= 44 && slots.every(s => s.y + slot <= height && s.x >= 0 && s.x + slot <= width));
    }
  }
});

test("a finger can pick up the long bar from its tray padding and drop it in the final release row", () => {
  const { game, document, window } = startGame("#10");
  const bar = game.pieces[5];
  const slot = document.querySelector("#tray").children[bar.i];
  const { gx, gy, cell, tcell } = game.layout;
  const rect = bar.el.getBoundingClientRect();
  const padding = touch(rect.left + 2 * tcell, rect.top - 6);
  slot.dispatch("pointerdown", padding);
  window.dispatch("pointermove", touch(gx + 3 * cell, gy + 3.5 * cell));
  assert.equal(bar.el.classList.contains("dragging"), true);
  assert.equal(game.boardCells[3][1].classList.contains("hint"), true);
  window.dispatch("pointerup", touch(gx + 3 * cell, gy + 2.5 * cell));
  assert.equal(bar.pos.r, 2);
  assert.equal(bar.pos.c, 1);

  slot.dispatch("pointerdown", padding);
  window.dispatch("pointermove", touch(gx + 3 * cell, gy + 4.5 * cell));
  assert.equal(bar.el.classList.contains("dragging"), false, "an empty slot can't move a placed piece");
});

test("a touch drop only displaces pieces after holding over the same squares", () => {
  const { game, window, move, click, runTimeout } = startGame("#1");
  const [top, , , bottom] = game.pieces;
  move(top, 1, 0);
  move(bottom, 3, 0);
  const before = JSON.stringify(game.occ);
  const { gx, gy, cell } = game.layout;
  const at = (r, c) => touch(gx + (c + 2) * cell, gy + (r + 0.5) * cell);
  bottom.el.dispatch("pointerdown", at(3, 0));
  window.dispatch("pointermove", at(1, 0));
  assert.equal(top.el.classList.contains("bumping"), false);
  runTimeout(300);
  assert.equal(top.el.classList.contains("bumping"), true);
  window.dispatch("pointerup", at(1, 0));
  assert.equal(top.pos, null);
  assert.equal(bottom.pos.r, 1);
  click("#undoBtn");
  assert.equal(JSON.stringify(game.occ), before);

  bottom.el.dispatch("pointerdown", at(3, 0));
  window.dispatch("pointermove", at(1, 0));
  window.dispatch("pointerup", at(1, 0));
  assert.equal(JSON.stringify(game.occ), before, "a quick drop restores both pieces");
  click("#undoBtn");
  assert.equal(bottom.pos, null, "a rejected drop doesn't consume an Undo");
});

test("a touch hold does not carry over to different squares", () => {
  const { game, window, move, runTimeout } = startGame("#1");
  const [top, , , bottom] = game.pieces;
  move(top, 1, 0);
  const { gx, gy, cell, tcell } = game.layout;
  const rect = bottom.el.getBoundingClientRect();
  bottom.el.dispatch("pointerdown", touch(rect.left + 2 * tcell, rect.top + tcell / 2));
  window.dispatch("pointermove", touch(gx + 2 * cell, gy + 1.5 * cell));
  runTimeout(300);
  assert.equal(top.el.classList.contains("bumping"), true);
  const next = touch(gx + 3 * cell, gy + 1.5 * cell);
  window.dispatch("pointermove", next);
  window.dispatch("pointerup", next);
  assert.equal(bottom.pos, null);
  assert.equal(top.pos.r, 1);
  assert.equal(top.el.classList.contains("bumping"), false);
});

test("cancelling a touch drag restores the piece without rotating it", () => {
  const { game, window, move } = startGame("?v=3&p=1");
  const piece = game.pieces[0];
  move(piece, 0, 0);
  const before = JSON.stringify({ pos: piece.pos, cells: piece.cells, occ: game.occ });
  const rect = piece.el.getBoundingClientRect();
  piece.el.dispatch("pointerdown", touch(rect.left + 5, rect.top + 5));
  window.dispatch("pointermove", touch(rect.left + 60, rect.top + 60));
  window.dispatch("pointercancel", touch(rect.left + 60, rect.top + 60));
  assert.equal(JSON.stringify({ pos: piece.pos, cells: piece.cells, occ: game.occ }), before);
  assert.equal(piece.el.classList.contains("dragging"), false);
});

test("Undo restores displaced pieces and skips rotations without undoing hints or time", () => {
  const session = startGame("#1", new Map([["squaroku-show-clock", "1"]]));
  const { game, document, move, tap, click } = session;
  const [top, cross, , bottom] = game.pieces;
  move(top, 0, 0);
  move(bottom, 1, 0);
  const before = JSON.stringify(game.occ);
  move(cross, 0, 0);
  assert.equal(top.pos, null);
  assert.equal(bottom.pos, null);
  click("#hintBtn");
  session.advanceTime(7000);
  click("#undoBtn");
  assert.equal(JSON.stringify(game.occ), before);
  assert.equal(cross.pos, null);
  assert.equal(game.CLUES.length, 15);
  assert.equal(document.querySelector("#clock").textContent, "0:07");
  const original = JSON.stringify(cross.cells);
  tap(cross);
  session.runTimeout(280);
  const rotated = JSON.stringify(cross.cells);
  assert.notEqual(rotated, original);
  click("#undoBtn");
  assert.equal(JSON.stringify(cross.cells), rotated);
  assert.equal(bottom.pos, null);
  assert.ok(top.pos);
  const afterUndo = JSON.stringify(game.occ);
  session.window.confirm = () => false;
  click("#startOverBtn");
  assert.equal(JSON.stringify(game.occ), afterUndo);
  session.window.confirm = () => true;
  click("#startOverBtn");
  assert.equal(document.querySelector("#undoBtn").disabled, true);
  assert.equal(game.CLUES.length, 14);
});

test("Undo restores a valid position when the new rotation cannot fit at the old edge", () => {
  const { game, move, tap, click } = startGame("#10", new Map([["squaroku-hide-rotation-tip", "1"]]));
  const bar = game.pieces[5];
  move(bar, 5, 0);
  const edge = JSON.stringify(game.occ);
  move(bar, 1, 0);
  tap(bar);
  tap(bar);
  assert.equal(new Set(bar.cells.map(([r]) => r)).size, 4);
  click("#undoBtn");
  assert.equal(bar.pos.r, 5);
  assert.equal(JSON.stringify(game.occ), edge);
});

test("tray and board rotations never consume a positioning Undo", () => {
  const session = startGame("#1", new Map([["squaroku-hide-rotation-tip", "1"]]));
  const { document, tap, move, click, game } = session;
  const piece = game.pieces[1];
  tap(piece);
  tap(piece);
  assert.equal(document.querySelector("#undoBtn").disabled, true);
  move(piece, 1, 1);
  tap(piece);
  tap(piece);
  const rotated = JSON.stringify(piece.cells);
  click("#undoBtn");
  assert.equal(piece.pos, null);
  assert.equal(JSON.stringify(piece.cells), rotated);
  assert.equal(document.querySelector("#undoBtn").disabled, true);
});

test("resume keeps a daily's exact board, hints and active time across midnight without starting another attempt", () => {
  const clock = { now: new Date(2026, 11, 16, 23, 58).getTime() };
  const store = new Map([["squaroku-show-clock", "1"], ["squaroku-hide-rotation-tip", "1"]]);
  const events = [];
  const options = { clock, windowProps: { gtag: (type, name) => { if (type === "event") events.push(name); } } };
  const first = startGame("?difficulty=hard#daily-3", store, options);
  first.tap(first.game.pieces[0]);
  first.runTimeout(280);
  first.move(first.game.pieces[0], 1, 2);
  first.click("#hintBtn");
  first.advanceTime(23000);
  first.document.hidden = true;
  first.fire("visibilitychange");
  first.advanceTime(180000);
  first.window.dispatch("pagehide");
  clock.now += 180000;
  const home = startGame("", store, { clock });
  assert.match(home.document.querySelector("#home").innerHTML, /Resume Daily #3 · Hard/);
  home.click("#resumeBtn");
  assert.equal(home.location.href, "https://example.test/?difficulty=hard#daily-3");
  assert.equal(startGame("?difficulty=hard#3", store, { clock }).game.state, "ready");
  assert.equal(startGame("?difficulty=easy#daily-3", store, { clock }).game.state, "ready");
  const next = startGame("?difficulty=hard#daily-3", store, options);
  assert.equal(next.game.state, "running");
  assert.equal(next.document.querySelector("#clock").textContent, "0:23");
  const snapshot = ({ game }) => JSON.stringify([game.occ, game.pieces.map((p) => p.cells), game.CLUES.map((c) => c.i)]);
  assert.equal(snapshot(first), snapshot(next));
  next.advanceTime(4000);
  next.move(next.game.pieces[0], 20, 0); // Return it to the tray before solveGame reorients it.
  solveGame(next);
  const history = JSON.parse(store.get("squaroku-attempts-v1"));
  assert.equal(history.length, 1);
  assert.equal(history[0].seconds, 27);
  assert.equal(history[0].dots, 1);
  for (const name of ["first_piece_placed", "puzzle_resumed", "puzzle_started", "puzzle_completed"]) {
    assert.equal(events.filter((event) => event === name).length, 1, name);
  }
  first.window.dispatch("pagehide");
  assert.equal(startGame("#daily-3", store, { clock }).game.state, "solved");
  assert.doesNotMatch(startGame("", store, { clock }).document.querySelector("#home").innerHTML, /Resume/);
});

test("an interrupted drag resumes at the last committed position; a malformed board is never partly applied", () => {
  const store = new Map();
  const first = startGame("#1", store);
  const p = first.game.pieces[0];
  first.move(p, 1, 1);
  const before = JSON.stringify(first.game.occ);
  const event = { pointerId: 1, pointerType: "touch", clientX: 45, clientY: 100, preventDefault() {} };
  p.el.dispatch("pointerdown", event);
  first.window.dispatch("pointermove", { ...event, clientY: 200 });
  assert.equal(p.pos, null);
  first.window.dispatch("pagehide");
  assert.equal(JSON.stringify(startGame("#1", store).game.occ), before);
  const drafts = JSON.parse(store.get("squaroku-unfinished-v1"));
  drafts["classic:3:easy:1"].board[3] = [0, 1, 1];
  store.set("squaroku-unfinished-v1", JSON.stringify(drafts));
  const invalid = startGame("#1", store);
  assert.equal(invalid.game.state, "ready");
  assert.ok(invalid.game.pieces.every((piece) => piece.pos === null));
  assert.match(invalid.document.querySelector("#toast").textContent, /Couldn't save or load/);
});

test("Beginner restores the player's outline on resume and after undoing their placement", () => {
  const store = new Map();
  const first = startGame("?difficulty=beginner#1", store);
  const piece = first.game.pieces[4];
  first.tap(piece);
  first.runTimeout(280);
  const next = startGame("?difficulty=beginner#1", store);
  const focused = next.game.pieces[piece.i];
  assertOutline(next.game, focused);
  assert.ok(next.game.pieces.every(p => !p.pos));
  next.move(focused, 1, 1);
  assert.ok(focused.pos);
  next.click("#undoBtn");
  assert.equal(focused.pos, null);
  assertOutline(next.game, focused);
  assert.ok(next.document.querySelector("#tray").children[focused.i].classList.contains("guided-slot"));
});

test("share attribution counts one arrival on first load and distinguishes handoff from cancellation", async () => {
  const events = [];
  const gtag = (type, name, data) => { if (type === "event") events.push([name, data]); };
  const session = startGame("?difficulty=easy&shared=result&other=private#1", new Map(), { windowProps: { gtag } });
  assert.equal(session.location.searchParams.has("shared"), false);
  await session.click("#sharePuzzleBtn");
  assert.deepEqual(events.map(([name]) => name), ["shared_link_opened", "board_viewed", "share", "share_handoff"]);
  assert.equal(events[0][1].content, "result");
  assert.equal(events[3][1].method, "clipboard");
  assert.doesNotMatch(session.getShared(), /private/);
  events.length = 0;
  const cancelled = startGame("#1", new Map(), { windowProps: { gtag }, globals: {
    navigator: { share: async () => { throw Object.assign(new Error("cancelled"), { name: "AbortError" }); } },
    matchMedia: () => ({ matches: true }),
  } });
  await cancelled.click("#sharePuzzleBtn");
  assert.deepEqual(events.map(([name]) => name), ["board_viewed", "share"]);
});


function countClueSolutions(game) {
  const N = 6;
  const blocked = game.occ.flat().reduce((mask, value, i) => value === -2 ? mask | (1n << BigInt(i)) : mask, 0n);
  const all = (1n << 36n) - 1n;
  const possibilities = game.pieces.map((piece) => {
    let cells = piece.def.cells;
    const seen = new Set(), placements = [];
    for (let turn = 0; turn < 4; turn++) {
      const minR = Math.min(...cells.map(([r]) => r));
      const minC = Math.min(...cells.map(([, c]) => c));
      const shape = cells.map(([r, c]) => [r - minR, c - minC]);
      const key = shape.map(([r, c]) => `${r},${c}`).sort().join(";");
      if (!seen.has(key)) {
        seen.add(key);
        for (let row = 0; row < N; row++) for (let col = 0; col < N; col++) {
          const abs = shape.map(([r, c]) => [r + row, c + col]);
          if (abs.some(([r, c]) => r >= N || c >= N)) continue;
          const mask = abs.reduce((m, [r, c]) => m | (1n << BigInt(r * N + c)), 0n);
          if (mask & blocked) continue;
          if (game.CLUES.some((clue) => Boolean(mask & (1n << BigInt(clue.i))) !== (clue.k === piece.i))) continue;
          placements.push(mask);
        }
      }
      cells = cells.map(([r, c]) => [c, -r]);
    }
    return placements;
  });
  let count = 0;
  function visit(occupied, used) {
    if (occupied === all) { count++; return; }
    let first = 0;
    while (occupied & (1n << BigInt(first))) first++;
    const bit = 1n << BigInt(first);
    for (let i = 0; i < possibilities.length && count < 2; i++) {
      if (used & (1 << i)) continue;
      for (const mask of possibilities[i]) {
        if ((mask & bit) && !(mask & occupied)) visit(occupied | mask, used | (1 << i));
        if (count >= 2) return;
      }
    }
  }
  visit(blocked, 0);
  return count;
}

test("previously saved data migrates without overwriting newer data", () => {
  const suffixes = ["colorblind", "hide-rotation-tip", "mode-history-v1",
    "completed-puzzles-v1", "stats-v1", "blocked-stats-v1"];
  const store = new Map([
    ["squzzler-colorblind", "1"],
    ["squzzler-hide-rotation-tip", "1"],
    ["squzzler-mode-history-v1", JSON.stringify({ mode: "classic", count: 2, prompted: 0 })],
    ["squzzler-completed-puzzles-v1", JSON.stringify({ "classic:3:1": true })],
    ["squzzler-stats-v1", JSON.stringify({ played: 2, wins: 2 })],
    ["squzzler-blocked-stats-v1", JSON.stringify({ played: 1, wins: 1 })],
  ]);
  const first = startGame("", store);
  assert.equal(first.location.href, "https://example.test/");
  assert.equal(homeNext("", store), "https://example.test/?difficulty=easy#2");
  for (const suffix of suffixes) {
    assert.equal(store.get(`squaroku-${suffix}`), store.get(`squzzler-${suffix}`));
  }
  store.set("squaroku-colorblind", "0");
  startGame("?p=2", store);
  assert.equal(store.get("squaroku-colorblind"), "0");
  assert.equal(store.get("squzzler-colorblind"), "1");
});

test("storage migration failure is reported without deleting previous data", () => {
  const store = new Map([["squzzler-colorblind", "1"]]);
  store.set = (key, value) => {
    if (key === "squaroku-colorblind") throw new Error("Storage unavailable");
    return Map.prototype.set.call(store, key, value);
  };
  const session = startGame("?p=1", store);
  assert.match(session.document.body.textContent, /could not be migrated/);
  assert.equal(store.get("squzzler-colorblind"), "1");
  assert.equal(store.has("squaroku-colorblind"), false);
});

test("legacy puzzle links are normalized to the current generation rules", () => {
  const examples = [
    "?p=1",
    "?v=1&p=1",
    "?v=2&p=1",
    "?mode=blocked&p=1",
    "?mode=blocked&v=1&p=1",
    "?mode=blocked&v=2&p=1",
  ];
  for (const search of examples) {
    const legacy = startGame(search);
    const mode = search.includes("mode=blocked") ? "mode=blocked&" : "";
    const current = startGame(`?${mode}v=3&p=1`);
    const snapshot = (game) => JSON.stringify({
      shapes: game.pieces.map((p) => p.def.shape), occ: game.occ, answer: game.ANSWER,
    });
    assert.equal(snapshot(legacy.game), snapshot(current.game));
    assert.equal(new URL(legacy.location.href).hash, "#1");
    assert.equal(new URL(legacy.location.href).search, "?difficulty=easy");
    assert.doesNotMatch(legacy.document.querySelector("#puzzleNumber").textContent, /Original/);
  }
});

test("varied puzzles have reproducible piece sets and a unique clue solution", () => {
  for (const mode of ["classic"]) {
    const sets = new Set(), layouts = new Set();
    let previousSet;
    for (let number = 1; number <= 12; number++) {
      const search = `?v=3&p=${number}${mode === "blocked" ? "&mode=blocked" : ""}`;
      const { game } = startGame(search);
      const pieceSet = game.pieces.map((p) => p.def.shape).sort().join("");
      sets.add(pieceSet);
      assert.notEqual(pieceSet, previousSet);
      assert.equal(pieceSet.includes("O"), number % 2 === 0);
      previousSet = pieceSet;
      const blocked = game.occ.flat().map((v, i) => v === -2 ? i : -1).filter((i) => i >= 0);
      layouts.add(blocked.join(","));
      assert.equal(blocked.length, mode === "blocked" ? 8 : 0);
      assert.equal(game.pieces.length, mode === "blocked" ? 7 : 9);
      assert.equal(countClueSolutions(game), 1);
      if (number === 1 || number === 12) {
        const repeat = startGame(search).game;
        assert.equal(JSON.stringify(repeat.pieces.map((p) => p.def)), JSON.stringify(game.pieces.map((p) => p.def)));
        assert.equal(JSON.stringify(repeat.occ), JSON.stringify(game.occ));
        assert.equal(JSON.stringify(repeat.ANSWER), JSON.stringify(game.ANSWER));
      }
    }
    assert.ok(sets.size >= 8, `only ${sets.size} different piece sets in ${mode}`);
    if (mode === "blocked") assert.ok(layouts.size >= 8);
  }
});

test("difficulty levels add deterministic clues without changing the original solutions", () => {
  const originalClues = [
    [0, 34, 13, 15, 22], [7, 2, 28, 0, 17], [35, 20, 25, 3, 12],
    [29, 33, 5, 12, 6], [19, 30, 2, 17, 10],
  ];
  for (let number = 1; number <= 5; number++) {
    let owner;
    for (const [level, count] of [["beginner", 18], ["easy", 14], ["medium", 10], ["hard", 7], ["expert", 5]]) {
      const session = startGame(`?difficulty=${level}#${number}`);
      const game = session.game;
      assert.equal(game.CLUES.length, count);
      assert.ok(originalClues[number - 1].every((index) => game.CLUES.some((clue) => clue.i === index)));
      assert.ok(game.CLUES.every((clue) => game.ANSWER.owner[clue.i] === clue.k));
      assert.equal(countClueSolutions(game), 1);
      if (owner) assert.equal(JSON.stringify(game.ANSWER.owner), owner);
      owner = JSON.stringify(game.ANSWER.owner);
      assert.equal(JSON.stringify(startGame(`?difficulty=${level}#${number}`).game.ANSWER), JSON.stringify(game.ANSWER));
    }
  }
});

test("a number whose first puzzle needed more than 5 dots gets a new 5-dot puzzle, with no gap", () => {
  const store = new Map([["squaroku-hide-rotation-tip", "1"]]);
  const expert = startGame("?difficulty=expert#6", store);
  assert.equal(expert.location.href, "https://example.test/?difficulty=expert#6");
  assert.equal(expert.game.CLUES.length, 5);
  assert.equal(countClueSolutions(expert.game), 1);
  assert.equal(expert.game.pieces.some((piece) => piece.def.shape === "O"), true);
  assert.ok(!expert.document.querySelector("#toast").textContent);
  for (const level of ["beginner", "easy", "medium", "hard"]) {
    const other = startGame(`?difficulty=${level}#6`, store);
    assert.equal(other.location.hash, "#6");
    assert.equal(JSON.stringify(other.game.ANSWER.owner), JSON.stringify(expert.game.ANSWER.owner));
  }
  const before = startGame("?difficulty=hard#5", store);
  before.click("#nextPuzzleBtn");
  assert.equal(before.location.hash, "#6");
  for (let number = 1; number <= 5; number++) solveGame(startGame(`?difficulty=expert#${number}`, store));
  assert.equal(homeNext("?difficulty=expert", store), "https://example.test/?difficulty=expert#6");
});

test("completions saved per level merge into one completion per puzzle", () => {
  const store = new Map([
    ["squaroku-hide-rotation-tip", "1"],
    ["squaroku-replaced-puzzles-cleared-v1", "1"],
    ["squaroku-completed-puzzles-v1", JSON.stringify({ "classic:3:easy:1": true, "classic:3:hard:1": true, "classic:3:expert:2": true })],
  ]);
  const session = startGame("?difficulty=medium#2", store);
  assert.equal(session.document.querySelector("#puzzleStatus").hidden, false);
  assert.deepEqual(JSON.parse(store.get("squaroku-completed-puzzles-v1")), { "classic:3:1": true, "classic:3:2": true });
  assert.equal(homeNext("", store), "https://example.test/?difficulty=easy#3");
});

test("results saved for replaced puzzle numbers are cleared once", () => {
  const store = new Map([
    ["squaroku-hide-rotation-tip", "1"],
    ["squaroku-completed-puzzles-v1", JSON.stringify({ "classic:3:expert:6": true, "classic:3:19": true, "classic:3:easy:7": true, "classic:2:6": true })],
    ["squaroku-dot-results-v1", JSON.stringify({ "classic:3:hard:6": 0, "classic:3:hard:7": 1 })],
    ["squaroku-attempts-v1", JSON.stringify([
      { id: "a", puzzle: "classic:3:hard:6", dots: 0, startDots: 7 },
      { id: "b", puzzle: "classic:3:hard:7", dots: 1, startDots: 7 },
    ])],
  ]);
  startGame("?difficulty=easy#8", store);
  assert.deepEqual(Object.keys(JSON.parse(store.get("squaroku-completed-puzzles-v1"))), ["classic:3:7", "classic:2:6"]);
  assert.deepEqual(JSON.parse(store.get("squaroku-dot-results-v1")), { "classic:3:hard:7": 1 });
  assert.deepEqual(JSON.parse(store.get("squaroku-attempts-v1")).map((entry) => entry.id), ["b"]);
  assert.equal(store.has("squaroku-dot-results-v1") && store.get("squaroku-replaced-puzzles-cleared-v1"), "1");

  solveGame(startGame("?difficulty=expert#6", store));
  startGame("?difficulty=expert#8", store);
  assert.equal(JSON.parse(store.get("squaroku-completed-puzzles-v1"))["classic:3:6"], true);

  const fresh = new Map([["squaroku-hide-rotation-tip", "1"]]);
  startGame("?difficulty=easy#8", fresh);
  assert.equal(fresh.has("squaroku-completed-puzzles-v1"), false);
  assert.equal(fresh.has("squaroku-dot-results-v1"), false);
  assert.equal(fresh.has("squaroku-attempts-v1"), false);
});

test("difficulty selection is accessible, locks during play until Start over, remembers the choice, and links override it", async () => {
  const store = new Map([["squaroku-hide-rotation-tip", "1"]]);
  const session = startGame("#3", store);
  const selector = session.document.querySelector("#difficultySelect");
  const locked = () => [selector.disabled, session.document.querySelector("#difficultyWrap").classList.contains("locked")];
  assert.equal(selector.value, "easy");
  assert.equal(session.document.querySelector("#difficultyLabel").textContent, "Easy");
  assert.deepEqual(locked(), [false, false]);
  assert.deepEqual(selector.children.map((option) => [option.value, option.textContent]), [
    ["beginner", "Beginner (guided) · 18 starting dots"],
    ["easy", "Easy · 14 starting dots"],
    ["medium", "Medium · 10 starting dots"],
    ["hard", "Hard · 7 starting dots"],
    ["expert", "Expert · 5 starting dots"],
  ]);
  const select = (value) => { selector.value = value; selector.onchange(); };
  session.tap(session.game.pieces[0]);
  assert.deepEqual(locked(), [true, true]);
  select("hard");
  assert.equal(session.location.href, "https://example.test/?difficulty=easy#3");
  assert.equal(selector.value, "easy");
  assert.equal(session.document.querySelector("#difficultyLabel").textContent, "Easy");
  assert.equal(store.has("squaroku-difficulty-v1"), false);
  session.click("#difficultyWrap");
  assert.equal(session.document.querySelector("#toast").textContent, "Tap Start over to change the level");
  session.click("#startOverBtn");
  assert.deepEqual(locked(), [false, false]);
  session.window.confirm = () => false;
  select("hard");
  assert.equal(session.location.href, "https://example.test/?difficulty=hard#3");
  assert.equal(store.get("squaroku-difficulty-v1"), "hard");
  const switched = startGame("?difficulty=hard#3", store, { firstVisit: true });
  assert.equal(switched.document.querySelector("#overlay").classList.contains("show"), false);
  const oldSwitchLink = startGame("?difficulty=hard&level-change=1#3", store, { firstVisit: true });
  assert.equal(oldSwitchLink.location.href, "https://example.test/?difficulty=hard#3");
  assert.equal(homeNext("", store), "https://example.test/?difficulty=hard#1");
  const linked = startGame("?difficulty=medium#3", store);
  await linked.click("#sharePuzzleBtn");
  assert.equal(linked.getShared(), "🧩 Can you solve Squaroku #3 (Medium)?\n👉 https://example.test/?difficulty=medium&shared=puzzle#3");
  assert.equal(store.get("squaroku-difficulty-v1"), "hard");
  assert.match(startGame("?difficulty=invalid#3").document.body.textContent, /invalid/);
});

test("an older cached page with newer game code reloads the current page once instead of breaking the board", () => {
  const gameVersion = fs.readFileSync(path.join(__dirname, "..", "game.js"), "utf8")
    .match(/const GAME_VERSION = "(\d+)";/)[1];
  assert.equal(PAGE_GAME_VERSION, gameVersion, "index.html must load the game.js version declared in game.js");
  const stale = startGame("?difficulty=beginner&level-change=1#3", new Map(), { firstVisit: true, pageVersion: "50" });
  assert.equal(stale.game, undefined);
  const refreshUrl = `https://example.test/?difficulty=beginner&level-change=1&updated=${gameVersion}#3`;
  assert.equal(stale.location.href, refreshUrl);
  const refreshed = startGame(`?difficulty=beginner&level-change=1&updated=${gameVersion}#3`, new Map(), { firstVisit: true });
  assert.equal(refreshed.location.href, "https://example.test/?difficulty=beginner#3");
  assert.equal(refreshed.game.pieces.length, 9);
  assert.equal(refreshed.document.querySelector("#overlay").classList.contains("show"), false);
  const stillStale = startGame(`?difficulty=beginner&level-change=1&updated=${gameVersion}#3`, new Map(), { pageVersion: "50" });
  assert.equal(stillStale.location.href, refreshUrl);
  assert.match(stillStale.document.body.textContent, /updated\. Please refresh/);
});

const examplePiece = session => session.document.querySelector("#play").children.find(el => el.classList.contains("example-piece"));

function assertOutline(game, piece) {
  const outlined = [];
  game.boardCells.forEach((row, r) => row.forEach((cell, c) => {
    if (cell.classList.contains("show-me-cell")) outlined.push([r, c]);
  }));
  assert.equal(JSON.stringify(outlined), JSON.stringify(piece ? game.TARGET[piece.i] : []));
}

test("Guided Beginner shows a real tray turn and matching drop without playing the move", () => {
  const store = new Map([["squaroku-show-clock", "1"]]);
  const pending = new Set();
  const session = startGame("?difficulty=beginner#1", store, { globals: {
    setTimeout(fn) { pending.add(fn); return fn; },
    clearTimeout(fn) { pending.delete(fn); },
  } });
  const { document, game } = session;
  const source = game.pieces.find(p => p.el.classList.contains("example-source"));
  const initial = JSON.stringify(source.cells);
  const copy = examplePiece(session);
  assert.equal(copy.getAttribute("aria-hidden"), "true");
  assert.equal(document.querySelector("#difficultyLabel").textContent, "Beginner");
  assert.equal(document.querySelector("#playStatus").textContent, "");
  assert.equal(document.querySelector("#hintBtn").hidden, true);
  assert.equal(document.querySelector("#hintBtn").onclick, undefined);
  assertOutline(game, source);
  assert.equal(document.querySelector("#difficultySelect").disabled, false);
  let landed = false;
  for (const fn of pending) {
    pending.delete(fn);
    fn();
    if (game.CLUES.some(cl => cl.el.classList.contains("example-match"))) {
      landed = true;
      const { gx, gy, cell } = game.layout;
      const squares = copy.children.map(pc => {
        const x = parseFloat(copy.style.left) + parseFloat(pc.style.left) - gx;
        const y = parseFloat(copy.style.top) + parseFloat(pc.style.top) - gy;
        return [Math.floor(y / cell), Math.floor(x / cell)];
      });
      assert.equal(JSON.stringify(squares.sort()), JSON.stringify([...game.TARGET[source.i]].sort()));
    }
  }
  assert.ok(landed);
  assert.equal(examplePiece(session), undefined);
  assert.equal(JSON.stringify(source.cells), initial);
  assert.ok(game.pieces.every(p => !p.pos));
  assert.equal(game.state, "ready");
  assert.ok(document.querySelector("#tray").children[source.i].classList.contains("guided-slot"));
  assertOutline(game, source);
  assert.ok(game.CLUES.every(cl => !cl.el.classList.contains("matching")));
  assert.equal(document.querySelector("#undoBtn").disabled, true);
  assert.equal(document.querySelector("#clock").textContent, "0:00");
  assert.equal(store.has("squaroku-attempts-v1"), false);
  assert.equal(store.has("squaroku-unfinished-v1"), false);
});

test("a tap takes over the example and the outline continues on restart or resume", () => {
  const store = new Map();
  const session = startGame("?difficulty=beginner#1", store);
  const piece = session.game.pieces.find(p => p.el.classList.contains("example-source"));
  const before = JSON.stringify(piece.cells);
  const slot = session.document.querySelector("#tray").children[piece.i];
  assert.ok(slot.classList.contains("needs-turn"));
  session.tap(piece);
  session.runTimeout(280);
  assert.equal(examplePiece(session), undefined);
  assert.notEqual(JSON.stringify(piece.cells), before);
  assert.equal(slot.classList.contains("needs-turn"), false);
  assertOutline(session.game, piece);
  assert.equal(piece.pos, null);
  const resumedTurn = startGame("?difficulty=beginner#1", store);
  assert.ok(resumedTurn.document.querySelector("#tray").children[piece.i].classList.contains("guided-slot"));
  assertOutline(resumedTurn.game, piece);
  session.click("#startOverBtn");
  assert.equal(examplePiece(session), undefined);
  assertOutline(session.game, session.game.pieces[0]);
  const resumed = startGame("?difficulty=beginner#1", store);
  assert.equal(examplePiece(resumed), undefined);
  assertOutline(resumed.game, resumed.game.pieces[0]);
  resumed.move(resumed.game.pieces[1], 0, 0);
  assertOutline(resumed.game, resumed.game.pieces[1]);
  assert.ok(resumed.game.pieces[1].el.classList.contains("guided-piece"));
  assert.ok(examplePiece(startGame("?difficulty=beginner#2", store)));
});

test("Beginner keeps the same outline after repeated missed drops without placing or prompting", () => {
  const session = startGame("?difficulty=beginner#1");
  for (let i = 0; i < 6; i++) session.move(session.game.pieces[0], -2, -2);
  assertOutline(session.game, session.game.pieces[0]);
  assert.ok(session.game.pieces.every(p => !p.pos));
  assert.equal(session.document.querySelector("#playStatus").textContent, "");
  assert.equal(session.document.querySelector("#toast").classList.contains("show"), false);
});

test("reduced motion starts directly with a highlighted piece and its outline", () => {
  const session = startGame("?difficulty=beginner#3", new Map(), {
    windowProps: { matchMedia: query => ({ matches: query.includes("reduced-motion") }) },
  });
  assert.equal(examplePiece(session), undefined);
  const active = session.game.pieces.find(p => session.document.querySelector("#tray").children[p.i].classList.contains("guided-slot"));
  assert.ok(active);
  assertOutline(session.game, active);
  assert.equal(session.game.state, "ready");
});

test("Beginner guides all nine pieces without charging hints and follows the player's choice", () => {
  const store = new Map();
  const session = startGame("?difficulty=beginner#1", store);
  const { game, document } = session;
  const active = () => game.pieces.filter(p => document.querySelector("#tray").children[p.i].classList.contains("guided-slot"));
  const choice = game.pieces.find(p => p !== active()[0]);
  session.tap(choice);
  session.runTimeout(280);
  assert.equal(active()[0], choice);
  for (let i = 0; i < 9; i++) {
    assert.equal(active().length, 1);
    const [piece] = active();
    assertOutline(game, piece);
    assert.equal(game.pieces.filter(p => p.pos).length, i);
    const target = game.TARGET[piece.i];
    const row = Math.min(...target.map(([r]) => r)), col = Math.min(...target.map(([, c]) => c));
    piece.cells = target.map(([r, c]) => [r - row, c - col]);
    session.move(piece, row, col);
    assert.ok(piece.pos && !active().includes(piece));
  }
  assert.equal(game.state, "won");
  assert.equal(active().length, 0);
  assertOutline(game, null);
  const [result] = JSON.parse(store.get("squaroku-attempts-v1"));
  assert.equal(result.showMeHints, 0);
  assert.equal(result.countsForTime, true);
});

test("Beginner results offer a choice to stay or to move to Easy on the next unsolved puzzle", () => {
  for (const [hash, button, level, next] of [["daily-1", "#tryEasyBtn", "easy", 2], ["2", "#nextBtn", "beginner", 3]]) {
    const store = new Map([["squaroku-completed-puzzles-v1", '{"classic:3:1":true}'], ["squaroku-difficulty-v1", "beginner"]]);
    const session = startGame(`?difficulty=beginner#${hash}`, store);
    assert.ok(examplePiece(session));
    solveGame(session);
    session.runTimeout(900);
    const results = session.document.querySelector("#modal").innerHTML;
    assert.match(results, /id="nextBtn">\s*<span>Next Squaroku<svg[^>]*tile-arrow.*Stay on Beginner/);
    assert.match(results, /id="tryEasyBtn">\s*<span>Harder Squaroku<svg[^>]*tile-arrow.*Move up to Easy/);
    session.click(button);
    assert.equal(session.location.href, `https://example.test/?difficulty=${level}#${next}`);
    assert.equal(store.get("squaroku-difficulty-v1"), level);
    session.click("#againBtn");
    assert.equal(examplePiece(session), undefined);
  }
});

test("choosing a different Beginner piece never clears occupied squares for the player", () => {
  const session = startGame("?difficulty=beginner#1");
  const { game, document } = session;
  assert.equal(document.body.classList.contains("beginner"), true);
  assert.equal(document.querySelector("#helpIconBtn").classList.contains("attention"), false);
  const [first, other] = game.pieces;
  const target = game.TARGET[0];
  const row = Math.min(...target.map(([r]) => r)), col = Math.min(...target.map(([, c]) => c));
  session.move(other, row, col);
  assert.ok(other.pos);
  const before = JSON.stringify(game.occ);
  session.tap(first);
  session.runTimeout(280);
  assertOutline(game, first);
  assert.equal(first.pos, null);
  assert.equal(JSON.stringify(game.occ), before);
});

test("Beginner outlines follow a drag and do not add hints to results or sharing", async () => {
  const store = new Map([["squaroku-hide-rotation-tip", "1"]]);
  const session = startGame("?difficulty=beginner#1", store);
  const { game, document, window } = session;
  assert.equal(game.CLUES.length, 18);
  const piece = game.pieces.find(p => !p.el.classList.contains("example-source"));
  const rect = piece.el.getBoundingClientRect();
  const event = (x, y) => ({ button: 0, pointerId: 1, pointerType: "mouse", clientX: x, clientY: y, preventDefault() {} });
  piece.el.dispatch("pointerdown", event(rect.left + 5, rect.top + 5));
  window.dispatch("pointermove", event(rect.left + 30, rect.top + 30));
  assertOutline(game, piece);
  assert.equal(document.querySelector("#playStatus").textContent, "");
  window.dispatch("pointerup", event(rect.left + 30, rect.top + 30));
  assertOutline(game, piece);
  assert.equal(piece.pos, null);
  solveGame(session);
  session.runTimeout(900);
  assert.match(document.querySelector("#modal").innerHTML, /<span class="tile-sub">Beginner<\/span><\/span>\s*<span class="solved-pill">/);
  assert.doesNotMatch(document.querySelector("#modal").innerHTML, /hint|added dot|result-rating/i);
  session.click("#resultStatsBtn");
  assert.match(document.querySelector("#statsPage").innerHTML, /distribution-row current"[^>]*aria-label="18 total dots, Beginner: 1 solve"/);
  session.click("#statsBackBtn");
  await session.click("#shareBtn");
  assert.match(session.getShared(), /^✅ I solved Squaroku #\d+ \(Beginner\)\nCan you solve it too\?/);
});

test("a puzzle solved at any level is completed at every level, and statistics combine every level", () => {
  const store = new Map([
    ["squaroku-hide-rotation-tip", "1"],
    ["squaroku-completed-puzzles-v1", JSON.stringify({ "classic:3:8": true })],
    ["squaroku-dot-results-v1", JSON.stringify({ "classic:3:8": 2 })],
  ]);
  solveGame(startGame("?difficulty=easy#1", store));
  const hard = startGame("?difficulty=hard#1", store);
  assert.equal(hard.document.querySelector("#puzzleStatus").hidden, false);
  hard.click("#statsBtn");
  const stats = hard.document.querySelector("#statsPage").innerHTML;
  assert.doesNotMatch(stats, /Before difficulty levels|<h3>Hard<\/h3>/);
  assert.match(stats, /<b>2<\/b><span>Tried/);
  assert.match(stats, /aria-label="7 total dots, Hard: 1 solve"/);
  assert.match(stats, /aria-label="14 total dots, Easy: 1 solve"/);
  hard.click("#statsBackBtn");
  hard.click("#playAgainBtn");
  solveGame(hard);
  assert.equal(homeNext("?difficulty=easy", store), "https://example.test/?difficulty=easy#2");
  assert.equal(homeNext("?difficulty=medium", store), "https://example.test/?difficulty=medium#2");
  const legacy = startGame("?difficulty=hard#8", store);
  assert.equal(legacy.document.querySelector("#puzzleStatus").textContent, "Solved");
  const completed = JSON.parse(store.get("squaroku-completed-puzzles-v1"));
  assert.deepEqual(completed, { "classic:3:8": true, "classic:3:1": true });
});

test("playing the same puzzle at another level is not a second distinct puzzle", () => {
  const store = new Map();
  const events = [];
  for (const search of ["?difficulty=easy#1", "?difficulty=hard#1", "?difficulty=hard#2"]) {
    const session = startGame(search, store);
    session.window.gtag = (...args) => args[0] === "event" && events.push(args[1]);
    session.tap(session.game.pieces[0]);
  }
  assert.deepEqual(events, ["puzzle_started", "puzzle_started", "puzzle_started", "second_puzzle_started"]);
});

test("legacy completion records do not count as completed current-version puzzles", () => {
  const store = new Map([
    ["squaroku-completed-puzzles-v1", JSON.stringify({ "classic:2:1": true })],
  ]);
  const old = startGame("?v=2&p=1", store);
  assert.equal(new URL(old.location.href).hash, "#1");
  assert.equal(old.document.querySelector("#puzzleStatus").hidden, true);
  old.click("#newGameBtn");
  assert.equal(String(old.location.href), "https://example.test/?difficulty=easy#2");
  assert.equal(homeNext("", store), "https://example.test/?difficulty=easy#1");
  assert.deepEqual(JSON.parse(store.get("squaroku-completed-puzzles-v1")), { "classic:2:1": true });
});

// Opens the home screen and taps "Play puzzle #N", returning where it goes.
function homeNext(search, store, options) {
  const home = startGame(search, store, options);
  assert.equal(home.document.querySelector("#home").hidden, false);
  home.click("#homeNextBtn");
  return String(home.location.href);
}

function solveGame(session) {
  session.game.pieces.forEach((piece, i) => {
    const cells = session.game.TARGET[i];
    const row = Math.min(...cells.map(([r]) => r));
    const col = Math.min(...cells.map(([, c]) => c));
    piece.cells = cells.map(([r, c]) => [r - row, c - col]);
    session.move(piece, row, col);
    if (session.document.querySelector("#overlay").classList.contains("show")) session.click("#rotationTipOk");
  });
  assert.equal(session.game.state, "won");
}

test("Android opens a launch challenge locally and checks before leaving it for another link", () => {
  let open;
  const App = {
    addListener(name, handler) {
      assert.equal(name, "appUrlOpen");
      open = url => handler({ url });
      open("https://squaroku.com/?difficulty=hard&challenge=1&time=65");
    },
  };
  const race = startGame("", new Map(), { app: true, windowProps: { Capacitor: { Plugins: { App } } } });
  assert.equal(race.location.href, "https://example.test/?difficulty=hard&challenge=1&time=65");
  assert.match(race.document.querySelector("#home").innerHTML, /1:05/);
  race.click("#challengeStart");
  race.window.confirm = () => false;
  open("https://squaroku.com/?difficulty=easy&shared=puzzle#daily-1");
  assert.equal(race.location.searchParams.get("challenge"), "1");
  race.window.confirm = () => true;
  open("https://squaroku.com/?difficulty=easy&shared=puzzle#daily-1");
  assert.equal(race.location.href, "https://example.test/?difficulty=easy&shared=puzzle#daily-1");
});

test("Android routes only Squaroku game links, not browser sign-in or other sites", () => {
  let open;
  const App = { addListener: (_, handler) => { open = url => handler({ url }); } };
  const session = startGame("", new Map(), { app: true, windowProps: { Capacitor: { Plugins: { App } } } });
  open("http://squaroku.com/index.html?difficulty=medium#23");
  for (const url of ["https://squaroku.com/app-signin.html", "squaroku://signin", "https://squaroku.com.example.org/#42"]) {
    open(url);
    assert.equal(session.location.href, "https://example.test/?difficulty=medium#23");
  }
  open("https://squaroku.com");
  assert.equal(session.location.href, "https://example.test/");
});

test("iOS navigates locally but sends public puzzle and result links to the native share sheet", async () => {
  const messages = [], events = [];
  const Plugins = {
    App: { addListener: () => assert.fail("iOS has no Android link handler") },
    Share: { share: async ({ text }) => messages.push(text) },
  };
  const ios = { app: true, baseUrl: "capacitor://localhost/", windowProps: {
    Capacitor: { getPlatform: () => "ios", Plugins },
    gtag: (type, name, data) => { if (type === "event") events.push(data); },
  } };
  const store = new Map();
  const home = startGame("", store, ios);
  assert.equal(home.document.querySelector("#installBtn").hidden, true);
  home.click("#homeNextBtn");
  assert.equal(home.location.href, "capacitor://localhost/?difficulty=beginner#1");
  assert.equal(events.at(-1).platform, "ios-app");

  const board = startGame("?difficulty=easy&private=1#1", store, ios);
  await board.click("#sharePuzzleBtn");
  assert.ok(messages[0].endsWith("https://squaroku.com/?difficulty=easy&shared=puzzle#1"));
  solveGame(board);
  board.runTimeout(900);
  await board.click("#shareBtn");
  assert.ok(messages[1].endsWith("https://squaroku.com/?difficulty=easy&shared=result#1"));
  board.click("#resultHomeBtn");
  assert.equal(board.location.protocol, "capacitor:");
  assert.equal(board.location.hash, "");
});

test("iOS can copy a challenge invitation without sharing the local scheme or private parameters", async () => {
  const race = startGame("?difficulty=easy&challenge=1&private=1", new Map(), {
    app: true, baseUrl: "capacitor://localhost", windowProps: { Capacitor: { getPlatform: () => "ios" } },
  });
  solveGame(race);
  race.runTimeout(900);
  await race.click("#shareBtn");
  assert.match(race.getShared(), /\nhttps:\/\/squaroku\.com\/\?difficulty=easy&challenge=1&time=\d+$/);
});

test("both challenge players race from their first drop, without hints or prior results", async () => {
  const store = new Map([["squaroku-completed-puzzles-v1", JSON.stringify({ "classic:3:1": true })]]);
  const math = Object.create(Math);
  math.random = () => 0;
  const home = startGame("", store, { globals: { Math: math } });
  home.click("#homeChallengeBtn");
  home.document.querySelector("#challengeLevel").value = "hard";
  home.click("#challengeStart");
  assert.equal(home.location.searchParams.get("challenge"), "1");
  const race = startGame(home.location.search, store);
  assert.equal(race.game.state, "running");
  assert.equal(race.document.querySelector("#puzzleNumber").textContent, "Challenge");
  assert.equal(race.document.querySelector("#puzzleStatus").hidden, true);
  assert.equal(race.document.querySelector("#clock").hidden, false);
  assert.equal(race.document.querySelector("#difficultySelect").disabled, true);
  assert.equal(race.document.querySelector("#hintBtn").disabled, true);
  assert.equal(race.game.CLUES.length, 7);
  assert.ok(race.game.pieces.every(p => !p.pos));
  race.advanceTime(30000);
  race.move(race.game.pieces[0], 0, 0);
  race.advanceTime(60000);
  race.click("#startOverBtn");
  assert.equal(race.document.querySelector("#clock").textContent, "1:00");
  assert.equal(race.document.querySelector("#hintBtn").disabled, true);
  race.advanceTime(5000);
  solveGame(race);
  race.runTimeout(900);
  await race.click("#shareBtn");
  assert.equal(race.getShared(), "I challenge you to beat 1:05 in Squaroku!\nhttps://example.test/?difficulty=hard&challenge=1&time=65");
  assert.equal(store.has("squaroku-attempts-v1"), false);
  assert.equal(store.has("squaroku-show-clock"), false);

  const link = new URL(race.getShared().split("\n").at(-1));
  const friend = startGame(link.search, store);
  assert.equal(friend.document.querySelector("#play").hidden, true);
  assert.match(friend.document.querySelector("#home").innerHTML, /1:05/);
  friend.advanceTime(90000);
  friend.click("#challengeStart");
  assert.equal(friend.document.querySelector("#play").hidden, false);
  assert.equal(friend.document.querySelector("#hintBtn").disabled, true);
  assert.equal(JSON.stringify(friend.game.ANSWER), JSON.stringify(race.game.ANSWER));
  friend.advanceTime(15000);
  friend.move(friend.game.pieces[0], 0, 0);
  friend.click("#undoBtn");
  friend.advanceTime(42000);
  solveGame(friend);
  friend.runTimeout(900);
  assert.match(friend.document.querySelector("#modal").innerHTML, /You won![\s\S]*Share back/);
  await friend.click("#shareBtn");
  assert.equal(friend.getShared(), "I beat your 1:05 with 0:42! Squaroku rematch?\nhttps://example.test/?difficulty=hard&challenge=1&time=42");
  const rematch = new URL(friend.getShared().split("\n").at(-1));
  assert.equal(rematch.searchParams.get("challenge"), link.searchParams.get("challenge"));
  assert.equal(rematch.searchParams.get("time"), "42");
  race.click("#viewBoardBtn");
  race.click("#playAgainBtn");
  assert.equal(race.game.state, "running");
  assert.equal(race.document.querySelector("#puzzleStatus").hidden, true);
  race.advanceTime(9000);
  race.fire("visibilitychange");
  assert.equal(race.document.querySelector("#clock").textContent, "0:00");
  friend.click("#resultHomeBtn");
  assert.equal(friend.location.href, "https://example.test/");
});

test("a Beginner challenge disables Hint and waits through rotations and missed drops", () => {
  const race = startGame("?difficulty=beginner&challenge=1");
  assert.equal(examplePiece(race), undefined);
  assertOutline(race.game, null);
  assert.doesNotMatch(race.document.querySelector("#playStatus").textContent, /highlighted|circled/);
  assert.ok(race.game.CLUES.every(cl => !cl.el.classList.contains("matching")));
  const piece = race.game.pieces[0];
  assert.equal(race.document.querySelector("#hintBtn").disabled, true);
  race.tap(piece);
  race.runTimeout(280);
  race.advanceTime(10000);
  race.move(piece, -2, -2);
  race.advanceTime(5000);
  race.fire("visibilitychange");
  assert.equal(piece.pos, null);
  assert.equal(race.document.querySelector("#clock").textContent, "0:00");
  race.move(piece, 0, 0);
  race.advanceTime(3000);
  race.fire("visibilitychange");
  assert.equal(race.document.querySelector("#clock").textContent, "0:03");
});

test("challenge play ignores and preserves an in-progress ordinary puzzle", async () => {
  const store = new Map();
  startGame("#1", store).click("#hintBtn");
  const draft = store.get("squaroku-unfinished-v1");
  const race = startGame("?difficulty=easy&challenge=1&time=9", store);
  race.click("#challengeStart");
  assert.equal(race.game.CLUES.length, 14);
  race.move(race.game.pieces[0], 0, 0);
  race.click("#undoBtn");
  race.advanceTime(9000);
  solveGame(race);
  race.runTimeout(900);
  assert.match(race.document.querySelector("#modal").innerHTML, /It's a tie!/);
  await race.click("#shareBtn");
  assert.match(race.getShared(), /^We tied at 0:09! Squaroku rematch\?\n/);
  assert.equal(store.get("squaroku-unfinished-v1"), draft);
  assert.equal(startGame("#1", store).game.CLUES.length, 15);
});

test("sharing a lost challenge credits the faster friend and sets the sender's rematch time", async () => {
  let message;
  const race = startGame("?difficulty=easy&challenge=1&time=45", new Map(), { globals: {
    matchMedia: query => ({ matches: query === "(pointer: coarse)" }),
    navigator: { share: async ({ text }) => { message = text; } },
  } });
  race.click("#challengeStart");
  race.move(race.game.pieces[0], 0, 0);
  race.click("#undoBtn");
  race.advanceTime(60000);
  solveGame(race);
  race.runTimeout(900);
  await race.click("#shareBtn");
  assert.equal(message, "You beat my 1:00 with 0:45! Squaroku rematch?\nhttps://example.test/?difficulty=easy&challenge=1&time=60");
});

test("invalid challenge links cannot open ordinary puzzles or supply invalid times", () => {
  for (const query of ["challenge=a", "difficulty=easy&challenge=1&time=-5", "difficulty=easy&challenge=1#daily-1"]) {
    assert.match(startGame(`?${query}`).document.body.textContent, /invalid/);
  }
});

test("first-run preview isolates progress, persists across puzzles, and restarts fresh", async () => {
  const store = new Map([
    ["squaroku-completed-puzzles-v1", JSON.stringify({ "classic:3:1": true, "classic:3:2": true })],
    ["squaroku-colorblind", "0"],
    ["squaroku-hide-rotation-tip", "1"],
  ]);
  const before = [...store];
  const previewStore = new Map([["unrelated", "keep"], ["squaroku-first-run-preview-v1", "old preview"]]);
  const welcome = startGame("?first-run=1#99", store, { firstVisit: true, previewStore });
  assert.equal(welcome.location.href, "https://example.test/?first-run=preview");
  assert.match(welcome.document.querySelector("#home").innerHTML, />Play today</);
  welcome.click("#homeNextBtn");
  assert.equal(String(welcome.location.href), "https://example.test/?first-run=preview&difficulty=beginner#1");
  const preview = startGame(welcome.location.search + welcome.location.hash, store, { firstVisit: true, previewStore });
  assert.equal(preview.document.querySelector("#overlay").classList.contains("show"), false);
  assert.ok(examplePiece(preview));
  assert.equal(preview.document.querySelector("#puzzleStatus").hidden, true);
  assert.equal(preview.document.querySelector("#cbBtn").attributes["aria-pressed"], "true");
  const events = [];
  preview.window.gtag = (...args) => args[0] === "event" && events.push(args);
  solveGame(preview);
  assert.deepEqual(events, []);
  await preview.click("#sharePuzzleBtn");
  assert.equal(preview.getShared(), "🧩 Can you solve Squaroku #1 (Beginner)?\n👉 https://example.test/?difficulty=beginner&shared=puzzle#1");
  preview.runTimeout(900);
  await preview.click("#shareBtn");
  assert.match(preview.getShared(), /https:\/\/example\.test\/\?difficulty=beginner&shared=result#1$/);
  assert.deepEqual([...store], before);

  const next = startGame("?first-run=preview#2", store, { firstVisit: true, previewStore });
  assert.equal(next.document.querySelector("#puzzleNumber").textContent, "Squaroku #2");
  assert.equal(next.document.querySelector("#helpIconBtn").classList.contains("attention"), false);
  next.click("#statsBtn");
  assert.match(next.document.querySelector("#statsPage").innerHTML, /<b>1<\/b><span>Tried/);
  assert.equal(homeNext("?first-run=1", store, { firstVisit: true, previewStore }),
    "https://example.test/?first-run=preview&difficulty=beginner#1");
  const restarted = startGame("?first-run=preview&difficulty=beginner#1", store, { firstVisit: true, previewStore });
  assert.equal(restarted.document.querySelector("#puzzleNumber").textContent, "Squaroku #1");
  assert.equal(restarted.document.querySelector("#puzzleStatus").hidden, true);
  assert.ok(examplePiece(restarted));
  restarted.click("#statsBtn");
  assert.match(restarted.document.querySelector("#statsPage").innerHTML, /<b>0<\/b><span>Tried/);
  assert.equal(previewStore.get("unrelated"), "keep");
  assert.deepEqual([...store], before);
});

test("first-run preview reports unavailable session storage without changing saved progress", () => {
  const store = new Map([["squaroku-completed-puzzles-v1", '{"classic:3:1":true}']]);
  const previewStore = new Map();
  previewStore.delete = () => { throw new Error("Storage unavailable"); };
  const preview = startGame("?first-run=1", store, { previewStore });
  assert.match(preview.document.body.textContent, /could not access browser storage/);
  assert.equal(store.get("squaroku-completed-puzzles-v1"), '{"classic:3:1":true}');
});

test("analytics records attempts, solves and the first second distinct puzzle", () => {
  const store = new Map([["squaroku-hide-rotation-tip", "1"]]);
  const events = [];
  const startTracked = (number) => {
    const session = startGame(`#${number}`, store);
    session.window.gtag = (...args) => args[0] === "event" && events.push(JSON.parse(JSON.stringify(args)));
    return session;
  };
  const first = startTracked(7);
  assert.deepEqual(events, []);
  first.click("#hintBtn");
  first.click("#hintBtn");
  first.advanceTime(65000);
  solveGame(first);
  const context = (number) => ({ puzzle_type: "numbered", puzzle_no: number, platform: "web", signed_in: "no" });
  assert.deepEqual(events, [
    ["event", "puzzle_started", { ...context(7), difficulty: "easy", replay: "no" }],
    ["event", "dot_added", { ...context(7), difficulty: "easy", added_dots: 1, level: "easy" }],
    ["event", "dot_added", { ...context(7), difficulty: "easy", added_dots: 2, level: "easy" }],
    ["event", "first_piece_placed", { ...context(7), difficulty: "easy", duration_s: 65 }],
    ["event", "puzzle_completed", { ...context(7), added_dots: 2, difficulty: "easy", show_me_hints: 0, level: "easy", duration_s: 65, replay: "no" }],
  ]);
  const replay = startTracked(7);
  replay.click("#playAgainBtn");
  solveGame(replay);
  assert.deepEqual(events.slice(5), [
    ["event", "play_again", { ...context(7), from: "solved" }],
    ["event", "puzzle_started", { ...context(7), difficulty: "easy", replay: "yes" }],
    ["event", "first_piece_placed", { ...context(7), difficulty: "easy", duration_s: 0 }],
    ["event", "puzzle_completed", { ...context(7), added_dots: 0, difficulty: "easy", show_me_hints: 0, level: "easy", duration_s: 0, replay: "yes" }],
  ]);
  const second = startTracked(2);
  second.tap(second.game.pieces[0]);
  assert.deepEqual(events.slice(9), [
    ["event", "puzzle_started", { ...context(2), difficulty: "easy", replay: "no" }],
    ["event", "second_puzzle_started", context(2)],
  ]);
  startTracked(3).click("#hintBtn");
  assert.equal(events.filter((event) => event[1] === "second_puzzle_started").length, 1);
});

test("second puzzle analytics uses saved completion history and works without analytics", () => {
  const store = new Map([["squaroku-completed-puzzles-v1", JSON.stringify({ "classic:3:8": true })]]);
  const second = startGame("#3", store);
  const events = [];
  second.window.gtag = (...args) => args[0] === "event" && events.push(args[1]);
  second.click("#hintBtn");
  assert.deepEqual(events, ["puzzle_started", "second_puzzle_started", "dot_added"]);
  const next = startGame("#4", store);
  next.click("#hintBtn");
  assert.equal(next.game.state, "running");
});

test("solved puzzle history resumes at an unsolved puzzle and supports replay and browsing", () => {
  const store = new Map([["squaroku-hide-rotation-tip", "1"]]);
  const first = startGame("?v=3&p=1", store);
  assert.equal(first.document.querySelector("#puzzleNumber").textContent, "Squaroku #1");
  assert.equal(first.document.querySelector("#puzzleStatus").hidden, true);
  assert.equal(first.document.querySelector("#prevPuzzleBtn").disabled, true);
  solveGame(first);
  assert.equal(first.document.querySelector("#puzzleStatus").hidden, false);
  assert.deepEqual(JSON.parse(store.get("squaroku-completed-puzzles-v1")), { "classic:3:1": true });

  assert.equal(homeNext("", store), "https://example.test/?difficulty=easy#2");
  const home = startGame("?difficulty=easy#2", store);
  assert.equal(home.document.querySelector("#puzzleStatus").hidden, true);
  home.click("#prevPuzzleBtn");
  assert.equal(String(home.location.href), "https://example.test/?difficulty=easy#1");
  const replay = startGame("?v=3&p=1", store);
  assert.equal(replay.document.querySelector("#puzzleStatus").hidden, false);
  assert.equal(replay.game.state, "solved");
  replay.click("#nextPuzzleBtn");
  assert.equal(String(replay.location.href), "https://example.test/?difficulty=easy#2");

  solveGame(startGame("?v=3&p=2", store));
  const unfinished = startGame("?v=3&p=3", store);
  unfinished.move(unfinished.game.pieces[0], 0, 0);
  unfinished.advanceTime(600000);
  assert.equal(unfinished.game.state, "running");
  assert.equal(unfinished.document.querySelector("#puzzleStatus").hidden, true);
  assert.equal(homeNext("", store), "https://example.test/?difficulty=easy#3");
  assert.equal(homeNext("?mode=blocked", store), "https://example.test/?difficulty=easy#3");
});

test("browsing asks before losing progress if the device cannot save", () => {
  const store = new Map();
  const session = startGame("?v=3&p=2", store);
  const write = session.localStorage.setItem;
  session.localStorage.setItem = (key, value) => {
    if (key === "squaroku-unfinished-v1") throw new Error("Storage full");
    write(key, value);
  };
  session.move(session.game.pieces[0], 0, 0);
  assert.match(session.document.querySelector("#toast").textContent, /Couldn't save/);
  session.window.confirm = () => false;
  session.click("#prevPuzzleBtn");
  assert.equal(session.location.href, "https://example.test/?difficulty=easy#2");
  session.window.confirm = () => true;
  session.click("#prevPuzzleBtn");
  assert.equal(String(session.location.href), "https://example.test/?difficulty=easy#1");
});

test("solves in another open tab are retained and shared links use the puzzle fragment", async () => {
  const store = new Map([["squaroku-hide-rotation-tip", "1"]]);
  const first = startGame("?v=3&p=1", store);
  const second = startGame("?v=3&p=2", store);
  solveGame(first);
  solveGame(second);
  const progress = JSON.parse(store.get("squaroku-completed-puzzles-v1"));
  assert.ok(progress["classic:3:1"]);
  assert.ok(progress["classic:3:2"]);
  second.runTimeout(900);
  await second.click("#shareBtn");
  assert.match(second.getShared(), /https:\/\/example\.test\/\?difficulty=easy&shared=result#2/);
});

test("completion changes in another tab update the badge without interrupting play", () => {
  const store = new Map([["squaroku-hide-rotation-tip", "1"]]);
  const active = startGame("#1", store);
  const other = startGame("#1", store);
  active.click("#hintBtn");
  solveGame(other);
  active.window.dispatch("storage", { key: "squaroku-completed-puzzles-v1", storageArea: active.localStorage });
  assert.equal(active.document.querySelector("#puzzleStatus").hidden, false);
  assert.equal(active.document.querySelector(".puzzle-label").title, "Squaroku #1 · Solved");
  assert.equal(active.game.state, "running");
  assert.equal(active.document.querySelector("#dotCount").textContent, "1");
  store.delete("squaroku-completed-puzzles-v1");
  active.window.dispatch("storage", { key: null, storageArea: active.localStorage });
  assert.equal(active.document.querySelector("#puzzleStatus").hidden, true);
  assert.equal(active.game.state, "running");
});

test("saved progress is announced for sign-in sync, and progress arriving from the account refreshes the game", () => {
  const store = new Map([["squaroku-hide-rotation-tip", "1"]]);
  const session = startGame("#1", store);
  let saves = 0;
  session.window.addEventListener("squaroku:saved", () => saves++);
  solveGame(session);
  assert.ok(saves >= 3, "completion, result and attempt saves are announced");
  assert.equal(typeof session.window.squarokuGame.openModal, "function");

  const preview = startGame("?first-run=preview#1", new Map([["squaroku-hide-rotation-tip", "1"]]));
  let previewSaves = 0;
  preview.window.addEventListener("squaroku:saved", () => previewSaves++);
  solveGame(preview);
  assert.equal(previewSaves, 0);
  assert.equal(preview.window.squarokuGame.preview, true);

  const homeStore = new Map();
  const home = startGame("", homeStore);
  assert.doesNotMatch(home.document.querySelector("#home").innerHTML, /home-stats/);
  homeStore.set("squaroku-completed-puzzles-v1", store.get("squaroku-completed-puzzles-v1"));
  home.window.dispatch("squaroku:synced", {});
  assert.match(home.document.querySelector("#home").innerHTML, /<b>1<\/b><span>Solved<\/span>/);

  assert.match(home.document.querySelector("#home").innerHTML, /Welcome!/);
  home.window.squarokuGame.setPlayerName("Daire");
  assert.match(home.document.querySelector("#home").innerHTML, /Welcome, Daire!/);
  assert.match(startGame("", homeStore).document.querySelector("#home").innerHTML, /Welcome, Daire!/, "the name is remembered");
  home.window.squarokuGame.setPlayerName("<b>");
  assert.match(home.document.querySelector("#home").innerHTML, /Welcome, &#60;b&#62;!/);
  home.window.squarokuGame.setPlayerName("");
  assert.equal(homeStore.has("squaroku-player-name"), false);
  assert.match(home.document.querySelector("#home").innerHTML, /Welcome!/);

  let opened = 0;
  home.window.squarokuCloud = { open: () => opened++ };
  home.click("#accountBtn");
  home.click("#homeSignInBtn");
  assert.equal(opened, 2);
});

test("open statistics and result screens update when another tab records an attempt", () => {
  const store = new Map([["squaroku-hide-rotation-tip", "1"]]);
  const stats = startGame("#1", store);
  stats.click("#statsBtn");
  const result = startGame("#2", store);
  solveGame(result);
  result.runTimeout(900);
  solveGame(startGame("#3", store));
  for (const session of [stats, result]) {
    session.window.dispatch("storage", { key: "squaroku-attempts-v1", storageArea: session.localStorage });
    session.window.dispatch("storage", { key: "squaroku-completed-puzzles-v1", storageArea: session.localStorage });
  }
  const updated = stats.document.querySelector("#statisticsContent").innerHTML;
  assert.match(updated, /<b>2<\/b><span>Tried<\/span>[\s\S]*<b>2<\/b><span>Solved/);
  assert.match(updated, /14 total dots, Easy: 2 solves/);
  assert.match(result.document.querySelector("#statisticsContent").innerHTML, /<b>2<\/b><span>Tried<\/span><\/div>\s*<div><i[^>]*>(?:<svg class="tick"[\s\S]*?<\/svg>|[^<]*)<\/i><b>2<\/b><span>Solved/);
  assert.equal(typeof result.document.querySelector("#againBtn").onclick, "function");
  assert.equal(typeof result.document.querySelector("#resultStatsBtn").onclick, "function");
  stats.click("#statsBackBtn");
  stats.window.dispatch("storage", { key: "squaroku-attempts-v1", storageArea: stats.localStorage });
  assert.equal(stats.document.querySelector("#statsPage").hidden, true);
  assert.equal(stats.document.querySelector("#statsPage").innerHTML, "");
});

test("legacy fingerprints migrate to identifiers and only matching numbers are marked completed", () => {
  const store = new Map([["squaroku-hide-rotation-tip", "1"]]);
  store.set("squaroku-completed-puzzles-v1", JSON.stringify({
    "classic:3:99": "same old fingerprint",
    "blocked:1:2": "another old fingerprint",
    "classic:3:3": true,
  }));
  const first = startGame("?v=3&p=1", store);
  assert.deepEqual(JSON.parse(store.get("squaroku-completed-puzzles-v1")), {
    "classic:3:99": true,
    "blocked:1:2": true,
    "classic:3:3": true,
  });
  first.click("#newGameBtn");
  assert.equal(String(first.location.href), "https://example.test/?difficulty=easy#2");
  assert.equal(homeNext("", store), "https://example.test/?difficulty=easy#1");
  solveGame(startGame("?difficulty=easy#1", store));
  assert.equal(homeNext("", store), "https://example.test/?difficulty=easy#2");
  assert.equal(startGame("?v=3&p=2", store).document.querySelector("#puzzleStatus").hidden, true);
  assert.equal(startGame("?v=3&p=99", store).document.querySelector("#puzzleStatus").hidden, false);
  assert.equal(startGame("?mode=blocked&p=2", store).document.querySelector("#puzzleStatus").hidden, true);
  const second = startGame("?v=3&p=2", store);
  second.click("#newGameBtn");
  assert.equal(String(second.location.href), "https://example.test/?difficulty=easy#4");
});

test("failed migration keeps old history and reports the storage error", () => {
  const key = "squaroku-completed-puzzles-v1";
  const original = JSON.stringify({ "classic:3:1": "old fingerprint" });
  const store = new Map([[key, original]]);
  store.set = (name, value) => {
    if (name === key) throw new Error("Storage unavailable");
    return Map.prototype.set.call(store, name, value);
  };
  const session = startGame("", store);
  assert.match(session.document.querySelector("#home").innerHTML, />Squaroku #2</);
  assert.equal(store.get(key), original);
  assert.match(session.document.querySelector("#toast").textContent, /could not be updated/);
});

test("invalid saved puzzle history is reported and not overwritten", () => {
  const store = new Map([
    ["squaroku-hide-rotation-tip", "1"],
    ["squaroku-completed-puzzles-v1", "{invalid"],
  ]);
  const session = startGame("?v=3&p=1", store);
  solveGame(session);
  assert.equal(store.get("squaroku-completed-puzzles-v1"), "{invalid");
  assert.match(session.document.querySelector("#toast").textContent, /could not be saved/);
});

test("clues show a cross for wrong pieces and restore their marker when uncovered", () => {
  for (const search of ["?p=1", "?mode=blocked&p=1"]) {
    const { game, click } = startGame(search, new Map([["squaroku-colorblind", "0"]]));
    const clue = game.CLUES[0];
    const setOwner = (owner) => {
      game.occ[clue.r][clue.c] = owner;
      game.refresh();
    };
    setOwner((clue.k + 1) % game.pieces.length);
    assert.equal(clue.el.textContent, "✕");
    assert.equal(clue.el.classList.contains("bad"), true);
    assert.equal(clue.el.classList.contains("ok"), false);
    click("#cbBtn");
    assert.equal(clue.el.textContent, "✕");
    setOwner(-1);
    assert.equal(clue.el.classList.contains("bad"), false);
    assert.notEqual(clue.el.textContent, "✕");
    click("#cbBtn");
    assert.equal(clue.el.textContent, "");
    setOwner(clue.k);
    assert.equal(clue.el.textContent, "");
    assert.equal(clue.el.classList.contains("ok"), true);
    assert.equal(clue.el.classList.contains("bad"), false);
    click("#cbBtn");
    assert.equal(clue.el.textContent, "");
  }
});

test("each puzzle deals the colours to its pieces in its own order", () => {
  const firstColours = [1, 2, 3, 4, 5, 6].map((number) =>
    startGame(`#${number}`, new Map([["squaroku-colorblind", "0"]])).game.pieces[0].cellEls[0].style.background);
  assert.ok(new Set(firstColours).size > 2, firstColours.join(" "));
  const again = startGame("#1", new Map([["squaroku-colorblind", "0"]])).game.pieces[0].cellEls[0].style.background;
  assert.equal(again, firstColours[0]);
});

test("colour-blind mode adds matching symbols without recolouring pieces or dots", () => {
  const { game, document, click } = startGame("#1", new Map([["squaroku-colorblind", "0"]]));
  const colours = () => [...game.pieces.map(p => p.cellEls[0].style.background),
    ...game.CLUES.map(cl => cl.el.style.background)];
  const normal = colours();
  click("#cbBtn");
  assert.equal(document.body.classList.contains("cb"), true);
  assert.deepEqual(colours(), normal);
  const symbols = game.pieces.map(p => p.cellEls[0].style["--sym"]);
  assert.equal(new Set(symbols).size, game.pieces.length);
  for (const cl of game.CLUES) {
    assert.equal(cl.el.style["--sym"], symbols[cl.k]);
    assert.equal(cl.el.style.background, game.pieces[cl.k].cellEls[0].style.background);
  }
  click("#cbBtn");
  assert.equal(document.body.classList.contains("cb"), false);
  assert.deepEqual(colours(), normal);
});

test("symbols and matching dot outlines contrast with every piece colour", () => {
  const { game } = startGame("#1");
  const clue = game.CLUES[0];
  const used = new Set();
  for (const piece of game.pieces) {
    clue.k = piece.i;
    game.occ[clue.r][clue.c] = piece.i;
    game.refresh();
    assert.equal(clue.el.classList.contains("ok"), true);
    assert.equal(clue.el.textContent, "");
    const bg = clue.el.style.background;
    assert.equal(piece.cellEls[0].style.background, bg);
    used.add(bg);
    const channels = bg.slice(1).match(/../g).map((hex) => {
      const c = parseInt(hex, 16) / 255;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    const luminance = channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
    const outline = clue.el.style["--clue-outline"];
    assert.equal(piece.cellEls[0].style.color, outline);
    assert.equal(clue.el.style.color, outline);
    assert.ok(outline === "#000" || outline === "#fff");
    const contrast = outline === "#000" ? (luminance + 0.05) / 0.05 : 1.05 / (luminance + 0.05);
    assert.ok(contrast >= 4.5, `${bg} against ${outline}: ${contrast}`);
  }
  assert.equal(used.size, game.pieces.length);
});

test("rotation reminder pauses the game after five different pieces", () => {
  for (const search of ["?p=1", "?mode=blocked&p=1"]) {
    const { game, document, click, move, advanceTime } = startGame(search);
    const overlay = document.querySelector("#overlay");
    for (let i = 0; i < 4; i++) move(game.pieces[i], 0, 0);
    move(game.pieces[0], 0, 0);
    assert.equal(overlay.classList.contains("show"), false);
    advanceTime(60000);
    move(game.pieces[4], 0, 0);
    assert.equal(overlay.classList.contains("show"), true);
    assert.match(document.querySelector("#modal").innerHTML, /Rotate pieces/);
    assert.equal(document.querySelector("#app").inert, true);
    const clueCount = game.CLUES.length;
    click("#hintBtn");
    move(game.pieces[5], 0, 0);
    assert.equal(game.CLUES.length, clueCount);
    assert.equal(game.pieces[5].pos, null);
    advanceTime(240000);
    assert.equal(game.state, "running");
    click("#rotationTipOk");
    assert.equal(document.querySelector("#app").inert, false);
    assert.equal(overlay.classList.contains("show"), false);
    advanceTime(1600);
    move(game.pieces[5], 0, 0);
    assert.equal(overlay.classList.contains("show"), false);
  }
});

test("dismissing the reminder via its backdrop resumes play", () => {
  const { game, document, move, advanceTime } = startGame("?p=1");
  for (let i = 0; i < 5; i++) move(game.pieces[i], 0, 0);
  const overlay = document.querySelector("#overlay");
  advanceTime(240000);
  overlay.dispatch("click", { target: overlay });
  assert.equal(overlay.classList.contains("show"), false);
  assert.equal(document.querySelector("#app").inert, false);
  advanceTime(180000);
  assert.equal(game.state, "running");
  assert.equal(document.querySelector("#dotCount").textContent, "");
});

test("rotating before five pieces prevents the reminder appearing", () => {
  const { game, document, tap, move, runTimeout } = startGame("?p=1");
  tap(game.pieces[0]);
  runTimeout(280);
  for (let i = 1; i < 6; i++) move(game.pieces[i], 0, 0);
  assert.equal(document.querySelector("#overlay").classList.contains("show"), false);
});

test("don't show again persists across games and modes", () => {
  const store = new Map();
  const first = startGame("?p=1", store);
  for (let i = 0; i < 5; i++) first.move(first.game.pieces[i], 0, 0);
  first.click("#rotationTipNever");
  assert.equal(store.get("squaroku-hide-rotation-tip"), "1");
  const next = startGame("?mode=blocked&p=2", store);
  for (let i = 0; i < 6; i++) next.move(next.game.pieces[i], 0, 0);
  assert.equal(next.document.querySelector("#overlay").classList.contains("show"), false);
});

test("a fifth tap rotates instead of interrupting the gesture with a reminder", () => {
  const { game, document, move, tap, runTimeout } = startGame("?p=1");
  for (let i = 0; i < 4; i++) move(game.pieces[i], 0, 0);
  tap(game.pieces[4]);
  assert.equal(document.querySelector("#overlay").classList.contains("show"), false);
  runTimeout(280);
  assert.equal(document.querySelector("#overlay").classList.contains("show"), false);
});

test("matching clue circle does not imply the piece is in its final position", () => {
  for (const search of ["?p=1", "?mode=blocked&p=1"]) {
    const { game, move } = startGame(search);
    let placement;
    for (const clue of game.CLUES) {
      const piece = game.pieces[clue.k];
      for (const [dr, dc] of piece.cells) {
        const row = clue.r - dr, col = clue.c - dc;
        const cells = piece.cells.map(([r, c]) => [row + r, col + c]);
        if (cells.every(([r, c]) => r >= 0 && r < 6 && c >= 0 && c < 6 && game.occ[r][c] === -1)
            && cells.some(([r, c]) => game.ANSWER.owner[r * 6 + c] !== clue.k)) {
          placement = { clue, piece, row, col };
          break;
        }
      }
      if (placement) break;
    }
    assert.ok(placement);
    move(placement.piece, placement.row, placement.col);
    assert.equal(placement.clue.el.textContent, "");
    assert.equal(placement.clue.el.classList.contains("ok"), true);
    assert.equal(game.state, "running");
  }
});



test("a finished board offers the next puzzle or a replay", () => {
  const session = startGame("?p=2");
  const { game, click, document, runTimeout, location, move } = session;
  solveGame(session);
  assert.equal(document.querySelector("#finishedBar").hidden, true, "hidden during the confetti");
  assert.equal(document.querySelector("#tools").hidden, true);
  runTimeout(900);
  const result = document.querySelector("#modal").innerHTML;
  assert.match(result, /Anytime Squaroku<\/span>[\s\S]*<b>100%<\/b><span>Solve rate/);
  assert.match(result, /id="shareBtn">SHARE[\s\S]*id="nextBtn">NEXT SQUAROKU<svg/);
  assert.match(result, /id="againBtn"><svg[^]*?<\/svg>PLAY AGAIN</);
  click("#viewBoardBtn");
  assert.equal(document.querySelector("#overlay").classList.contains("show"), false);
  assert.equal(document.querySelector("#finishedBar").hidden, false);
  click("#finishedNextBtn");
  assert.equal(String(location.href), "https://example.test/?difficulty=easy#3");
  click("#againBtn");
  assert.equal(game.state, "ready");
  assert.equal(document.querySelector("#finishedBar").hidden, true);
  assert.equal(document.querySelector("#tools").hidden, false);
  assert.equal(document.querySelector("#dotCount").textContent, "");
  assert.equal(document.querySelector("#hintBtn").classList.contains("has-count"), false);
  assert.equal(document.querySelector("#hintBtn").attributes["aria-label"], "Get a hint: adds a clue dot; 0 added dots");
  for (const i of [0, 2, 3, 4]) move(game.pieces[i], 0, 0);
  assert.equal(document.querySelector("#overlay").classList.contains("show"), false);
  move(game.pieces[5], 0, 0);
  assert.equal(document.querySelector("#overlay").classList.contains("show"), true);
});
test("a solved Squaroku reopens showing its answer until Play again", () => {
  const store = new Map([["squaroku-hide-rotation-tip", "1"]]);
  solveGame(startGame("?difficulty=easy#2", store));
  const { game, document, click, move } = startGame("?difficulty=hard#2", store);
  assert.equal(game.state, "solved");
  game.pieces.forEach((piece, i) => assert.equal(
    JSON.stringify(piece.cells.map(([r, c]) => [piece.pos.r + r, piece.pos.c + c]).sort()), JSON.stringify([...game.TARGET[i]].sort())));
  assert.equal(document.querySelector("#board").classList.contains("solved"), true);
  assert.equal(document.querySelector("#tools").hidden, true);
  assert.equal(document.querySelector("#finishedBar").hidden, false);
  assert.equal(document.querySelector("#puzzleStatus").hidden, false);
  assert.equal(document.querySelector("#timerWrap").classList.contains("finished"), true, "Solved shows as a word");
  const before = game.pieces[0].pos;
  move(game.pieces[0], 0, 0);
  assert.equal(game.pieces[0].pos, before, "the answer can't be dragged");
  click("#hintBtn");
  assert.equal(game.state, "solved");
  click("#playAgainBtn");
  assert.equal(game.state, "ready");
  assert.ok(game.pieces.every((piece) => piece.pos === null));
  assert.equal(document.querySelector("#tools").hidden, false);
  assert.equal(document.querySelector("#finishedBar").hidden, true);
  assert.equal(document.querySelector("#board").classList.contains("solved"), false);
  assert.equal(document.querySelector("#timerWrap").classList.contains("finished"), false);
  solveGame({ game, document, click, move });
});
test("Play again stays playable across difficulty changes without clearing completion", () => {
  const store = new Map();
  solveGame(startGame("#2", store));
  let session = startGame("#2", store);
  session.click("#playAgainBtn");
  for (const level of ["hard", "easy"]) {
    const selector = session.document.querySelector("#difficultySelect");
    selector.value = level;
    selector.onchange();
    const { search, hash } = session.location;
    session = startGame(search + hash, store);
    assert.equal(session.game.state, "ready");
    assert.ok(session.game.pieces.every((piece) => piece.pos === null));
    assert.equal(session.location.href, `https://example.test/?difficulty=${level}#2`);
  }
  assert.equal(startGame("#2", store).game.state, "solved");
});
test("games open ready without a splash and instructions remain in the menu", () => {
  for (const search of ["?p=1", "?mode=blocked&p=1"]) {
    const { game, document, click, move } = startGame(search);
    assert.equal(game.state, "ready");
    assert.equal(document.querySelector("#overlay").classList.contains("show"), false);
    click("#newGameBtn");
    assert.equal(game.state, "ready");
    click("#helpBtn");
    assert.match(document.querySelector("#modal").innerHTML, /id="guideTitle">How to play/);
    click("#guideClose");
    move(game.pieces[1], 0, 0);
    assert.equal(game.state, "running");
  }
});

test("the ? button opens a six-step picture guide before and during play", () => {
  const store = new Map([["squaroku-hide-rotation-tip", "1"]]);
  const session = startGame("#1", store);
  const { game, document, click, move, press } = session;
  const events = [];
  session.window.gtag = (type, name, parameters) => { if (type === "event" && name.startsWith("guide_")) events.push([name, { ...parameters }]); };
  const overlay = document.querySelector("#overlay");
  const activeSteps = () => [0, 1, 2, 3, 4, 5].filter((k) => document.querySelector(`#guideSlide${k}`).classList.contains("active"));
  assert.equal(document.querySelector("#helpIconBtn").classList.contains("attention"), true);
  click("#helpIconBtn");
  assert.equal(overlay.classList.contains("show"), true);
  assert.equal(overlay.classList.contains("guide-screen"), true);
  assert.equal(document.querySelector("#app").inert, true);
  const html = document.querySelector("#modal").innerHTML;
  assert.equal(html.match(/class="guide-slide"/g).length, 6);
  for (const title of ["Drag pieces onto the board", "Fill the whole board", "Match the dots", "Tap to turn",
    "Right dot, wrong place?", "Stuck? Tap Hint"]) assert.ok(html.includes(`<h3>${title}</h3>`), title);
  assert.match(html, /<h3>Fill the whole board<\/h3>\s*<p>[^<]*Every Squaroku has <b>exactly one answer<\/b>/);
  assert.equal(document.querySelector("#helpIconBtn").classList.contains("attention"), false);
  assert.equal(store.get("squaroku-guide-seen-v1"), "1");
  assert.deepEqual(activeSteps(), [0]);
  assert.equal(document.querySelector("#guideBack").disabled, true);
  assert.equal(document.querySelector("#guideDot0").attributes["aria-current"], "step");
  click("#guideNext");
  assert.deepEqual(activeSteps(), [1]);
  assert.equal(document.querySelector("#guideBack").disabled, false);
  assert.equal(document.querySelector("#guideSlide0").attributes["aria-hidden"], "true");
  assert.equal(document.querySelector("#guideDot0").attributes["aria-current"], undefined);
  click("#guideBack");
  assert.deepEqual(activeSteps(), [0]);
  press("ArrowRight");
  press("ArrowRight");
  assert.deepEqual(activeSteps(), [2]);
  press("ArrowLeft");
  assert.deepEqual(activeSteps(), [1]);
  click("#guideDot5");
  assert.deepEqual(activeSteps(), [5]);
  assert.equal(document.querySelector("#guideNext").textContent, "LET'S PLAY");
  click("#guideDot4");
  click("#guideDot5");
  click("#guideNext");
  assert.equal(overlay.classList.contains("show"), false);
  assert.equal(overlay.classList.contains("guide-screen"), false);
  assert.equal(document.querySelector("#app").inert, false);
  const context = { puzzle_type: "numbered", puzzle_no: 1, platform: "web", signed_in: "no", difficulty: "easy" };
  assert.deepEqual(events, [["guide_opened", context], ["guide_finished", context]]);

  move(game.pieces[1], 0, 0);
  assert.equal(game.state, "running");
  click("#helpIconBtn");
  assert.deepEqual(activeSteps(), [0]);
  assert.equal(document.querySelector("#guideNext").textContent, "NEXT");
  press("Escape");
  assert.equal(overlay.classList.contains("show"), false);
  click("#helpIconBtn");
  click("#guideClose");
  assert.equal(overlay.classList.contains("show"), false);
  assert.equal(game.state, "running");
  assert.deepEqual(events.map(([name]) => name), ["guide_opened", "guide_finished", "guide_opened", "guide_opened"]);
  click("#helpBtn");
  assert.equal(overlay.classList.contains("guide-screen"), true);
  assert.deepEqual(activeSteps(), [0]);
  click("#guideClose");
});

test("the picture guide explains Beginner outlines and the ? is highlighted only for new players", () => {
  const beginner = startGame("?difficulty=beginner#1");
  beginner.click("#helpIconBtn");
  const html = beginner.document.querySelector("#modal").innerHTML;
  assert.ok(html.includes("<h3>Follow the outline</h3>"));
  assert.ok(html.includes("where the highlighted piece fits"));
  assert.doesNotMatch(html, /\btray\b|\bhint\b/i);
  assert.doesNotMatch(html, /adds a new dot/);
  const attention = (entries) => startGame("#1", new Map(entries), { firstVisit: true })
    .document.querySelector("#helpIconBtn").classList.contains("attention");
  assert.equal(attention([]), true);
  assert.equal(attention([["squaroku-guide-seen-v1", "1"]]), false);
  assert.equal(attention([["squaroku-completed-puzzles-v1", JSON.stringify({ "classic:3:easy:2": true })]]), false);
  const session = startGame("#1", new Map([["squaroku-hide-rotation-tip", "1"]]));
  assert.equal(session.document.querySelector("#helpIconBtn").classList.contains("attention"), true);
  solveGame(session);
  assert.equal(session.document.querySelector("#helpIconBtn").classList.contains("attention"), false);
});

// Finds a piece with two spots where it covers one of its own dots without matching the answer.
function misplacedSpots(game) {
  const n = Math.sqrt(game.ANSWER.owner.length);
  for (const piece of game.pieces) {
    const target = new Set(game.TARGET[piece.i].map(([r, c]) => r * n + c));
    const spots = [];
    for (const clue of game.CLUES.filter((cl) => cl.k === piece.i)) {
      for (const [dr, dc] of piece.cells) {
        const row = clue.r - dr, col = clue.c - dc;
        const cells = piece.cells.map(([r, c]) => [row + r, col + c]);
        if (cells.some(([r, c]) => r < 0 || c < 0 || r >= n || c >= n)) continue;
        if (cells.every(([r, c]) => target.has(r * n + c))) continue;
        if (!spots.some(([r, c]) => r === row && c === col)) spots.push([row, col]);
      }
    }
    if (spots.length >= 2) return { piece, spots };
  }
  throw new Error("no misplaced spots found");
}

// Moving a piece onto the spot it already occupies is a tap, so alternate between two spots.
function shuffleBetween(session, piece, spots) {
  let at = spots.findIndex(([r, c]) => piece.pos?.r === r && piece.pos?.c === c);
  return () => {
    at = (at + 1) % spots.length;
    const [row, col] = spots[at];
    session.move(piece, row, col);
    assert.equal(piece.pos?.r, row);
    assert.equal(piece.pos?.c, col);
  };
}

test("a stuck new player is told once that a piece on its dot can still be in the wrong place", () => {
  const tip = /cover its dot and still be in the wrong place/;
  const store = new Map([["squaroku-hide-rotation-tip", "1"]]);
  const session = startGame("#1", store);
  const toastText = () => session.document.querySelector("#toast").textContent || "";
  const { piece, spots } = misplacedSpots(session.game);
  const shuffle = shuffleBetween(session, piece, spots.slice(0, 2));
  for (let i = 0; i < 4 && !tip.test(toastText()); i++) shuffle();
  assert.match(toastText(), tip);
  session.document.querySelector("#toast").textContent = "";
  for (let i = 0; i < 8; i++) shuffle();
  assert.doesNotMatch(toastText(), tip);
  assert.match(toastText(), /Stuck\? Tap Hint for an extra dot/);

  const experienced = startGame("#1", new Map([
    ["squaroku-hide-rotation-tip", "1"],
    ["squaroku-completed-puzzles-v1", JSON.stringify(Object.fromEntries([2, 3, 4, 5, 7].map((n) => [`classic:3:easy:${n}`, true])))],
  ]));
  const wrong = misplacedSpots(experienced.game);
  const shuffleExperienced = shuffleBetween(experienced, wrong.piece, wrong.spots.slice(0, 2));
  for (let i = 0; i < 5; i++) shuffleExperienced();
  assert.doesNotMatch(experienced.document.querySelector("#toast").textContent || "", tip);

  const correct = startGame("#1", new Map([["squaroku-hide-rotation-tip", "1"]]));
  const owned = correct.game.pieces.find((p) => correct.game.CLUES.some((cl) => cl.k === p.i));
  const cells = correct.game.TARGET[owned.i];
  const row = Math.min(...cells.map(([r]) => r));
  const col = Math.min(...cells.map(([, c]) => c));
  owned.cells = cells.map(([r, c]) => [r - row, c - col]);
  correct.move(owned, row, col);
  for (let i = 0; i < 4; i++) {
    correct.move(owned, 20, 0); // dropped below the board, back to the tray
    assert.equal(owned.pos, null);
    correct.move(owned, row, col);
    assert.equal(owned.pos?.r, row);
  }
  assert.doesNotMatch(correct.document.querySelector("#toast").textContent || "", tip);
});

test("only newly added dots blink, for 2 seconds", () => {
  const { game, click, runTimeout } = startGame("?v=3&p=1");
  assert.ok(game.CLUES.every((cl) => !cl.el.classList.contains("shimmer")));
  const initial = game.CLUES.length;
  click("#hintBtn");
  assert.equal(game.CLUES.length, initial + 1);
  const added = game.CLUES[initial];
  assert.equal(added.el.classList.contains("shimmer"), true);
  assert.ok(game.CLUES.slice(0, initial).every((cl) => !cl.el.classList.contains("shimmer")));
  runTimeout(2000);
  assert.equal(added.el.classList.contains("shimmer"), false);
});



test("added dots move the level, and Start over clears the board and dots and unlocks the chosen level in the same attempt", async () => {
  const store = new Map([["squaroku-hide-rotation-tip", "1"]]);
  const session = startGame("?difficulty=expert#1", store);
  const { game, document, click } = session;
  const events = [];
  session.window.gtag = (...args) => args[0] === "event" && events.push(args[1]);
  const startOverBtn = document.querySelector("#startOverBtn");
  const selector = document.querySelector("#difficultySelect");
  const level = () => [document.querySelector("#difficultyLabel").textContent, selector.value, selector.disabled];
  const toastText = () => document.querySelector("#toast").textContent;
  assert.equal(game.CLUES.length, 5);
  assert.equal(startOverBtn.disabled, true);
  click("#hintBtn");
  assert.equal(game.CLUES.length, 6);
  assert.equal(toastText(), "Extra dot added · now Hard");
  assert.deepEqual(level(), ["Hard", "hard", true]);
  assert.equal(startOverBtn.disabled, false);
  const piece = game.pieces[0];
  const cells = game.TARGET[0];
  const row = Math.min(...cells.map(([r]) => r));
  const col = Math.min(...cells.map(([, c]) => c));
  piece.cells = cells.map(([r, c]) => [r - row, c - col]);
  session.move(piece, row, col);
  assert.ok(piece.pos);
  click("#startOverBtn");
  assert.equal(game.state, "ready");
  assert.ok(game.pieces.every((p) => !p.pos));
  assert.ok(game.occ.flat().every((v) => v < 0));
  assert.equal(game.CLUES.length, 5);
  assert.equal(document.querySelector("#dotCount").textContent, "");
  assert.deepEqual(level(), ["Expert", "expert", false]);
  assert.equal(startOverBtn.disabled, true);

  click("#hintBtn");
  assert.equal(toastText(), "Extra dot added · now Hard");
  solveGame(session);
  assert.deepEqual(events, ["puzzle_started", "dot_added", "first_piece_placed", "start_over", "dot_added", "puzzle_completed"]);
  const attempts = JSON.parse(store.get("squaroku-attempts-v1"));
  assert.deepEqual(attempts.map(({ dots, startDots }) => [dots, startDots]), [[1, 5]]);
  assert.deepEqual(level(), ["Hard", "hard", true]);
  session.runTimeout(900);
  assert.match(document.querySelector("#modal").innerHTML,
    /<span class="tile-sub">Expert → Hard · 1 hint<\/span><\/span>\s*<span class="solved-pill">/);
  click("#resultStatsBtn");
  assert.match(document.querySelector("#statsPage").innerHTML, /aria-label="6 total dots, Hard: 1 solve"/);
  click("#statsBackBtn");
  await click("#shareBtn");
  assert.match(session.getShared(), /^✅ I solved Squaroku #1 \(Expert → Hard\)\n⭐ Squaroku Pro · 1 added dot\n/);
  click("#difficultyWrap");
  assert.equal(toastText(), "Tap Play again to change the level");
  click("#againBtn");
  assert.deepEqual(level(), ["Expert", "expert", false]);

  const easy = startGame("?difficulty=easy#6", store);
  for (let i = 0; i < 4; i++) easy.click("#hintBtn");
  assert.equal(easy.game.CLUES.length, 18);
  assert.equal(easy.document.querySelector("#toast").textContent, "Extra dot added · now Beginner");
  assert.equal(easy.document.querySelector("#difficultyLabel").textContent, "Beginner");
});

test("How to play never opens by itself, opens the picture guide from the menu, and colour-blind mode starts on until turned off", () => {
  const opensItself = (n) => {
    const s = new Map([["squaroku-completed-puzzles-v1", JSON.stringify(Object.fromEntries(Array.from({ length: n }, (_, i) => [`classic:3:easy:${i + 2}`, true])))]]);
    return startGame("", s, { firstVisit: true }).document.querySelector("#overlay").classList.contains("show");
  };
  assert.deepEqual([0, 4, 5, 10, 20].map(opensItself), [false, false, false, false, false]);
  const store = new Map();
  const first = startGame("", store, { firstVisit: true });
  first.click("#helpBtn");
  const help = first.document.querySelector("#modal").innerHTML;
  assert.match(help, /id="guideTitle">How to play/);
  assert.doesNotMatch(help, /helpTitle|example-board/);
  first.click("#guideClose");
  assert.equal(first.document.querySelector("#overlay").classList.contains("show"), false);
  assert.equal(first.document.querySelector("#cbBtn").attributes["aria-pressed"], "true");
  assert.equal(first.document.body.classList.contains("cb"), true);
  first.click("#cbBtn");
  assert.equal(first.document.querySelector("#cbBtn").attributes["aria-pressed"], "false");
  assert.equal(store.get("squaroku-colorblind"), "0");
  assert.equal(startGame("", store).document.querySelector("#cbBtn").attributes["aria-pressed"], "false");
});

test("fragment links reproduce a puzzle and old links lose version and mode parameters", () => {
  const old = startGame("?v=2&mode=blocked&p=10");
  const linked = startGame("#10");
  assert.equal(old.location.href, "https://example.test/?difficulty=easy#10");
  assert.equal(linked.location.href, old.location.href);
  assert.equal(JSON.stringify(linked.game.ANSWER), JSON.stringify(old.game.ANSWER));
  assert.equal(JSON.stringify(linked.game.pieces.map((p) => p.def)), JSON.stringify(old.game.pieces.map((p) => p.def)));
  linked.click("#nextPuzzleBtn");
  assert.equal(linked.location.href, "https://example.test/?difficulty=easy#11");
  const invalid = startGame("#9999999999999999999999");
  assert.match(invalid.document.body.textContent, /invalid/);
});

test("the menu opens the bundled privacy policy without dropping a live challenge", () => {
  const session = startGame("?difficulty=easy#10", new Map(), { app: true });
  session.click("#menuBtn");
  session.click("#privacyBtn");
  assert.equal(session.location.href, "https://example.test/privacy-policy.html");
  assert.equal(session.document.querySelector("#gameMenu").hidden, true);

  const race = startGame("?difficulty=hard&challenge=1&time=65");
  const challengeUrl = race.location.href;
  race.move(race.game.pieces[0], 0, 0);
  race.window.confirm = () => false;
  race.click("#privacyBtn");
  assert.equal(race.location.href, challengeUrl);
  race.window.confirm = () => true;
  race.click("#privacyBtn");
  assert.equal(race.location.href, "https://example.test/privacy-policy.html");
});

test("the puzzle can be shared from the menu before it is solved", async () => {
  const session = startGame("?v=3&p=10");
  session.click("#menuBtn");
  await session.click("#sharePuzzleBtn");
  assert.equal(session.getShared(), "🧩 Can you solve Squaroku #10 (Easy)?\n👉 https://example.test/?difficulty=easy&shared=puzzle#10");
  assert.equal(session.game.state, "ready");
});

test("dot results count every replay while retaining the best result and share a fragment link", async () => {
  const key = "squaroku-dot-results-v1";
  const store = new Map([
    ["squaroku-hide-rotation-tip", "1"],
    ["squaroku-completed-puzzles-v1", JSON.stringify({ "classic:3:9": true })],
  ]);
  const first = startGame("#1", store);
  assert.equal(first.document.querySelector("#dotCount").textContent, "");
  assert.equal(first.document.querySelector("#hintBtn").classList.contains("has-count"), false);
  first.click("#hintBtn");
  assert.equal(first.document.querySelector("#dotCount").textContent, "1");
  assert.equal(first.document.querySelector("#hintBtn").classList.contains("has-count"), true);
  assert.equal(first.document.querySelector("#dotAnnouncement").textContent, "1 added dot");
  assert.equal(first.document.querySelector("#hintBtn").attributes["aria-label"], "Get a hint: adds a clue dot; 1 added dot");
  first.click("#hintBtn");
  assert.equal(first.document.querySelector("#dotCount").textContent, "2");
  assert.equal(first.document.querySelector("#dotAnnouncement").textContent, "2 added dots");
  solveGame(first);
  first.runTimeout(900);
  assert.match(first.document.querySelector("#modal").innerHTML, /⭐ Sharp Thinker[\s\S]*Squaroku #1<\/span>[\s\S]*· 2 hints</);
  assert.doesNotMatch(first.document.querySelector("#modal").innerHTML, /distribution-row|Daily Squaroku/);
  first.click("#resultStatsBtn");
  assert.match(first.document.querySelector("#statsPage").innerHTML, /distribution-row current"[^>]*16 total dots, Easy: 1 solve"/);
  first.click("#statsBackBtn");
  await first.click("#shareBtn");
  assert.match(first.getShared(), /^✅ I solved Squaroku #1 \(Easy\)\n⭐ Sharp Thinker · 2 added dots\nCan you beat that\? 👉 https:\/\/example\.test\/\?difficulty=easy&shared=result#1$/);

  const replay = startGame("#1", store);
  replay.click("#playAgainBtn");
  replay.click("#hintBtn");
  solveGame(replay);
  assert.equal(JSON.parse(store.get(key))["classic:3:easy:1"], 1);
  const worse = startGame("#1", store);
  worse.click("#playAgainBtn");
  worse.click("#hintBtn"); worse.click("#hintBtn");
  solveGame(worse);
  assert.equal(JSON.parse(store.get(key))["classic:3:easy:1"], 1);
  const second = startGame("#2", store);
  solveGame(second);
  second.runTimeout(900);
  second.click("#resultStatsBtn");
  const html = second.document.querySelector("#statsPage").innerHTML;
  assert.match(html, /14 total dots, Easy: 1 solve"/);
  assert.match(html, /15 total dots, Easy: 1 solve"/);
  assert.match(html, /16 total dots, Easy: 2 solves"/);
  assert.match(html, /<b>3<\/b><span>Tried/);
  assert.match(html, /<b>0<\/b><span>Max streak/);
  assert.match(html, /style="width:50%"/);
  assert.match(html, /style="width:100%"/);
  second.click("#statsBackBtn");
  second.runTimeout(900);
  assert.equal(JSON.parse(store.get("squaroku-attempts-v1")).length, 4);
});

test("result titles have individual levels through four dots and grouped levels after that", () => {
  for (const [dots, title] of [
    [0, "Dotless Expert"], [1, "Squaroku Pro"], [2, "Sharp Thinker"], [3, "Clever Solver"],
    [4, "Nicely Done"], [5, "Looking Good"], [6, "Looking Good"], [7, "Keep It Rolling"],
    [9, "Keep It Rolling"], [10, "Way to Go"], [12, "Way to Go"], [13, "Good Job"],
  ]) {
    const session = startGame("?difficulty=expert#7", new Map([["squaroku-hide-rotation-tip", "1"]]));
    for (let i = 0; i < dots; i++) session.click("#hintBtn");
    solveGame(session);
    session.runTimeout(900);
    assert.match(session.document.querySelector("#modal").innerHTML, new RegExp(`⭐ ${title}</p>`));
    assert.equal(session.document.querySelector("#overlay").classList.contains("results-screen"), true);
    assert.equal(session.document.querySelector("#app").inert, true);
    session.click("#viewBoardBtn");
    assert.equal(session.document.querySelector("#overlay").classList.contains("results-screen"), false);
    assert.equal(session.document.querySelector("#app").inert, false);
  }
});

test("abandoned attempts affect win rate, and numbered puzzles don't make a daily streak", () => {
  const store = new Map([["squaroku-hide-rotation-tip", "1"]]);
  solveGame(startGame("#1", store));
  solveGame(startGame("#2", store));
  const abandoned = startGame("#3", store);
  abandoned.click("#hintBtn");
  abandoned.click("#startOverBtn");
  const next = startGame("#4", store);
  solveGame(next);
  next.runTimeout(900);
  next.click("#resultStatsBtn");
  const html = next.document.querySelector("#statsPage").innerHTML;
  assert.match(html, /<b>4<\/b><span>Tried/);
  assert.match(html, /<b>75%<\/b><span>Solve rate/);
  assert.match(html, /<b>0<\/b><span>Current streak/);
  assert.match(html, /<b>0<\/b><span>Max streak/);
  assert.match(html, /14 total dots, Easy: 3 solves/);
});

test("daily streak counts daily puzzles solved on their own day, expires after a missed day, and keeps its maximum", () => {
  const store = new Map([["squaroku-hide-rotation-tip", "1"]]);
  const clock = { now: new Date(2026, 11, 20, 12).getTime() };
  const setDay = (day) => { clock.now = new Date(2026, 11, day, 12).getTime(); };
  const daily = (number) => startGame(`#daily-${number}`, store, { clock });
  const stats = () => {
    const current = startGame("#20", store, { clock });
    current.click("#statsBtn");
    return current.document.querySelector("#statsPage").innerHTML;
  };
  solveGame(daily(7));
  solveGame(startGame("#1", store, { clock }));
  assert.match(stats(), /<b>1<\/b><span>Current streak/);
  setDay(21);
  assert.match(stats(), /<b>1<\/b><span>Current streak/);
  solveGame(daily(6)); // an earlier daily solved late doesn't count
  assert.match(stats(), /<b>1<\/b><span>Current streak/);
  solveGame(daily(8));
  setDay(22);
  solveGame(daily(9));
  assert.match(stats(), /<b>3<\/b><span>Current streak/);
  assert.match(stats(), /<b>3<\/b><span>Max streak/);
  setDay(24);
  assert.match(stats(), /<b>0<\/b><span>Current streak/);
  solveGame(daily(11));
  assert.match(stats(), /<b>1<\/b><span>Current streak/);
  assert.match(stats(), /<b>3<\/b><span>Max streak/);
});

test("a daily puzzle solved after midnight doesn't count toward the streak", () => {
  const store = new Map([["squaroku-hide-rotation-tip", "1"]]);
  const clock = { now: new Date(2026, 11, 20, 23, 50).getTime() };
  const active = startGame("#daily-7", store, { clock });
  active.click("#hintBtn");
  clock.now = new Date(2026, 11, 21, 0, 10).getTime();
  solveGame(active);
  active.runTimeout(900);
  assert.match(active.document.querySelector("#modal").innerHTML, /<b>0<\/b><span>Current streak/);
  assert.match(active.document.querySelector("#modal").innerHTML, /<b>0<\/b><span>Max streak/);
  assert.doesNotMatch(active.document.querySelector("#modal").innerHTML, /tile-badge/);
});

test("before a first solve the board is quiet unless there is an impossible gap", () => {
  const { game, document, move, click } = startGame("#1", new Map(), { app: true });
  const status = document.querySelector("#playStatus");
  assert.equal(status.textContent, "");
  move(game.pieces[1], 0, 0); // The S piece cuts off the top-left square.
  assert.equal(game.boardCells[0][0].classList.contains("dead"), true);
  assert.match(status.textContent, /gap can't be filled/);
  click("#undoBtn");
  assert.equal(status.textContent, "");
  assert.equal(game.boardCells[0][0].classList.contains("dead"), false);
});

test("phone picker marks completions, closes without reloading and jumps at the selected level", () => {
  const store = new Map([["squaroku-completed-puzzles-v1", JSON.stringify({ "classic:3:2": true })]]);
  const { click, document, location, press } = startGame("?difficulty=hard#1", store);
  click("#pickerBtn");
  assert.equal(document.querySelector("#pickerPrev").disabled, true);
  const nearby = document.querySelector("#nearbyPuzzles").children;
  assert.equal(nearby[0].getAttribute("aria-current"), "true");
  assert.equal(nearby[1].textContent, "2 ✓");
  press("Escape");
  assert.equal(document.querySelector("#puzzlePicker").hidden, true);
  click("#pickerBtn");
  nearby[1].onclick();
  assert.equal(location.href, "https://example.test/?difficulty=hard#2");
});

test("Daily picker rejects future and invalid numbers and stays in Daily mode", () => {
  const clock = { now: new Date(2026, 11, 16, 12).getTime() };
  const { click, document, location } = startGame("#daily-3", new Map(), { clock });
  click("#pickerBtn");
  assert.equal(document.querySelector("#pickerNext").disabled, true);
  assert.deepEqual(document.querySelector("#nearbyPuzzles").children.map(b => b.textContent), ["1", "2", "3"]);
  const jump = (value) => {
    document.querySelector("#jumpNumber").value = value;
    document.querySelector("#puzzleJump").onsubmit({ preventDefault() {} });
  };
  for (const value of ["0", "4", "1.2", ""]) {
    jump(value);
    assert.match(document.querySelector("#jumpError").textContent, /1 to 3/);
    assert.equal(location.hash, "#daily-3");
  }
  jump("2");
  assert.equal(location.hash, "#daily-2");
});

test("daily puzzles have their own links, label, arrows and share text", async () => {
  const store = new Map([["squaroku-hide-rotation-tip", "1"]]);
  const clock = { now: new Date(2026, 11, 16, 12).getTime() }; // Daily #3

  const daily = startGame("?difficulty=easy#daily-3", store, { clock });
  const { document } = daily;
  assert.equal(document.querySelector("#puzzleNumber").textContent, "Daily #3");
  assert.equal(document.querySelector("#prevPuzzleBtn").disabled, false);
  assert.equal(document.querySelector("#nextPuzzleBtn").disabled, true);
  assert.equal(document.querySelector("#toast").classList.contains("show"), false);
  assert.equal(document.querySelector("#playStatus").textContent, "");
  assert.notDeepEqual(daily.game.TARGET, startGame("#3", new Map(), { clock }).game.TARGET);
  solveGame(daily);
  daily.runTimeout(900);
  const result = document.querySelector("#modal").innerHTML;
  assert.match(result, /result-tile daily[\s\S]*Today's Squaroku[\s\S]*new one tomorrow<\/span><\/span>\s*<span class="solved-pill">[\s\S]*🔥<\/i><b>1<\/b><span>Current streak/);
  assert.doesNotMatch(result, /tile-badge/);
  assert.match(result, /Daily Squaroku<\/span>\s*<div><i[^>]*><svg class="tick"[\s\S]*?<\/svg><\/i><b>1<\/b><span>Solved/);
  assert.doesNotMatch(result, /Anytime Squaroku/);
  await daily.click("#shareBtn");
  assert.equal(daily.getShared(), "✅ I solved Squaroku Daily #3 (Easy)\n⭐ Perfect fit · no added dots\nCan you solve it too? 👉 https://example.test/?difficulty=easy&shared=result#daily-3");
  daily.click("#nextBtn");
  assert.equal(daily.location.href, "https://example.test/?difficulty=easy#1");

  store.set("squaroku-player-name", "Daire");
  const earlier = startGame("#daily-2", store, { clock });
  assert.equal(earlier.document.querySelector("#nextPuzzleBtn").disabled, false);
  solveGame(earlier);
  earlier.runTimeout(900);
  const past = earlier.document.querySelector("#modal").innerHTML;
  assert.match(past, /Well done, Daire!/);
  assert.match(past, /tile-title">Daily #2</);
  assert.doesNotMatch(past, /Today's|tomorrow/);
  earlier.click("#viewBoardBtn");
  earlier.click("#prevPuzzleBtn");
  assert.equal(earlier.location.href, "https://example.test/?difficulty=easy#daily-1");
  assert.equal(startGame("#daily-1", store, { clock }).document.querySelector("#prevPuzzleBtn").disabled, true);
  assert.equal(startGame("#daily-4", store, { clock }).document.querySelector("#puzzleNumber").textContent, "Daily #4");
  assert.match(startGame("#daily-5", store, { clock }).document.body.textContent, /daily Squaroku isn't available yet/);
  assert.match(startGame("#daily-0", store, { clock }).document.body.textContent, /invalid/);

  clock.now = new Date(2026, 11, 17, 12).getTime();
  const next = startGame("#daily-4", store, { clock });
  solveGame(next);
  next.runTimeout(900);
  assert.match(next.document.querySelector("#modal").innerHTML, /🔥<\/i><b>2<\/b><span>Current streak/);
  await next.click("#shareBtn");
  assert.match(next.getShared(), /Perfect fit · no added dots\n🔥 2-day streak\nCan you solve it too\? 👉 https:\/\/example\.test\/\?difficulty=easy&shared=result#daily-4$/);
});

test("analytics starts on the first view everywhere, without assuming consent to cookies", () => {
  for (const [zone, storage] of [["Europe/Dublin", "denied"], ["UTC", "denied"], ["", "denied"], ["America/New_York", "granted"]]) {
    const store = new Map();
    const options = { globals: { Intl: { DateTimeFormat: () => ({ resolvedOptions: () => ({ timeZone: zone }) }) } } };
    const session = startGame("?shared=puzzle&source=private#1", store, options);
    assert.equal(session.document.head.children.length, 1);
    const queue = session.window.dataLayer;
    assert.equal(queue[0][0], "consent");
    assert.equal(queue[0][2].analytics_storage, storage, zone);
    assert.equal(queue[0][2].ad_storage, "denied");
    assert.ok(queue.some((args) => args[0] === "event" && args[1] === "board_viewed"));
    assert.doesNotMatch(JSON.stringify(queue), /source=private/);
    assert.equal(store.has("squaroku-analytics-consent"), false);
  }
  assert.equal(startGame("?first-run=1").document.head.children.length, 0);
});

test("a saved opt-out blocks loading and the in-game switch stops events immediately and across visits", () => {
  const store = new Map([["squaroku-analytics-consent", "denied"]]);
  const session = startGame("#1", store);
  assert.equal(session.document.head.children.length, 0);
  session.click("#analyticsBtn");
  assert.equal(session.document.head.children.length, 1);
  session.click("#hintBtn");
  const queue = session.window.dataLayer;
  assert.ok(queue.some((args) => args[1] === "dot_added"));
  session.document.cookie = "_ga=abc; unrelated=value";
  session.click("#analyticsBtn");
  assert.match(session.document.cookie, /^_ga=; Max-Age=0/);
  const count = queue.length;
  session.click("#hintBtn");
  assert.equal(queue.length, count);
  assert.equal(startGame("", store).document.head.children.length, 0);
});

test("turning analytics back on does not restore a withdrawn cookie grant in Europe", () => {
  const key = "squaroku-analytics-consent";
  const store = new Map([[key, "granted"]]);
  const session = startGame("", store, { globals: {
    Intl: { DateTimeFormat: () => ({ resolvedOptions: () => ({ timeZone: "Europe/Dublin" }) }) },
  } });
  const queue = session.window.dataLayer;
  assert.equal(queue[0][2].analytics_storage, "granted");
  session.window.dispatch("storage", { storageArea: session.localStorage, key, newValue: "denied" });
  session.click("#analyticsBtn");
  assert.equal(queue.at(-1)[1], "update");
  assert.equal(queue.at(-1)[2].analytics_storage, "denied");
  assert.equal(session.document.head.children.length, 1);
});

test("analytics records leaving a daily without an account identifier", () => {
  const store = new Map();
  const clock = { now: new Date(2026, 11, 16, 12).getTime() };
  const events = [];
  const gtag = (...args) => events.push(JSON.parse(JSON.stringify(args.slice(1))));
  const daily = startGame("#daily-3", store, { clock, windowProps: { gtag } });
  daily.click("#hintBtn");
  daily.advanceTime(30000);
  daily.window.dispatch("pagehide");
  assert.deepEqual(events[0], [{ user_properties: { signed_in: "no" } }]);
  assert.deepEqual(events.at(-1), ["puzzle_left", { puzzle_type: "daily", puzzle_no: 3, platform: "web", signed_in: "no",
    difficulty: "easy", added_dots: 1, show_me_hints: 0, filled: 0, duration_s: 30 }]);
  assert.deepEqual(events.find((event) => event[0] === "puzzle_started")[1], { puzzle_type: "daily", puzzle_no: 3, platform: "web",
    signed_in: "no", difficulty: "easy", replay: "no" });

  // Only the signed-in flag is remembered for the next visit.
  daily.window.squarokuGame.setAccount("uid123");
  events.length = 0;
  daily.window.squarokuGame.track("stats_opened");
  assert.deepEqual(events, [[{ user_properties: { signed_in: "yes" } }],
    ["stats_opened", { puzzle_type: "daily", puzzle_no: 3, platform: "web", signed_in: "yes" }]]);
  assert.equal(store.get("squaroku-signed-in"), "1");
  const later = startGame("#2", store);
  const laterEvents = [];
  later.window.gtag = (...args) => laterEvents.push(JSON.parse(JSON.stringify(args.slice(1))));
  later.window.squarokuGame.track("stats_opened");
  assert.equal(laterEvents.at(-1)[1].signed_in, "yes");
});

test("Send feedback opens an email with the puzzle details", () => {
  const session = startGame("?difficulty=medium#4");
  session.click("#feedbackBtn");
  assert.match(session.document.querySelector("#modal").innerHTML, /Send feedback/);
  session.document.querySelector("#feedbackText").value = "  Love it  ";
  session.click("#feedbackSendBtn");
  const mail = new URL(session.location.href);
  assert.equal(mail.protocol + mail.pathname, "mailto:squaroku@gmail.com");
  assert.equal(mail.searchParams.get("subject"), "Squaroku feedback");
  assert.match(mail.searchParams.get("body"), /^Love it\n\n---\nSquaroku: #4\nLevel: Medium\nGame version: \d+\nPlatform: web\n/);
});

test("older best results import once without inventing streak history", () => {
  const store = new Map([["squaroku-dot-results-v1", JSON.stringify({ "classic:3:1": 2, "classic:3:2": 1 })]]);
  const first = startGame("#1", store);
  first.click("#statsBtn");
  let html = first.document.querySelector("#statsPage").innerHTML;
  assert.match(html, /<b>2<\/b><span>Tried/);
  assert.match(html, /<b>0<\/b><span>Max streak/);
  first.click("#statsBackBtn");
  first.click("#hintBtn");
  solveGame(first);
  const second = startGame("#2", store);
  second.click("#statsBtn");
  html = second.document.querySelector("#statsPage").innerHTML;
  assert.doesNotMatch(html, /Before difficulty levels/);
  assert.match(html, /<b>2<\/b><span>Tried/);
  assert.match(html, /6 total dots, Hard: 1 solve"/);
  assert.match(html, /7 total dots, Hard: 1 solve"/);
  assert.match(html, /15 total dots, Easy: 1 solve"/);
  assert.match(html, /<b>0<\/b><span>Max streak/);
});

test("statistics chart every level's solves by total dots in bands coloured by level, without zero counts", () => {
  const store = new Map([
    ["squaroku-hide-rotation-tip", "1"],
    ["squaroku-attempts-v1", JSON.stringify([
      { id: "before-levels", puzzle: "classic:3:4", dots: 2 },
      { id: "medium", puzzle: "classic:3:medium:3", dots: 3 },
      { id: "hard", puzzle: "classic:3:hard:2", dots: 1 },
      { id: "beginner", puzzle: "classic:3:beginner:1", dots: 0, showMeHints: 1 },
      { id: "unfinished", puzzle: "classic:3:easy:5", dots: null },
    ])],
  ]);
  const expert = startGame("?difficulty=expert#1", store);
  assert.equal(expert.game.CLUES.length, 5);
  solveGame(expert);
  expert.runTimeout(900);
  assert.equal(JSON.parse(store.get("squaroku-attempts-v1")).at(-1).startDots, 5);
  expert.click("#resultStatsBtn");
  let html = expert.document.querySelector("#statsPage").innerHTML;
  assert.match(html, /<b>5<\/b><span>Tried/);
  assert.match(html, /distribution-row current"[^>]*aria-label="5 total dots, Expert: 1 solve"/);

  const easy = startGame("?difficulty=easy#1", store);
  easy.click("#statsBtn");
  html = easy.document.querySelector("#statsPage").innerHTML;
  assert.match(html, /<b>5<\/b><span>Tried/);
  assert.doesNotMatch(html, /distribution-row current/);
  const bands = html.split('class="dot-band band-').slice(1).map((band) => ({
    level: band.slice(0, band.indexOf('"')),
    name: band.match(/class="band-name" aria-hidden="true">(\w+)</)[1],
    rows: [...band.matchAll(/class="dot-axis">(\d+)</g)].map((match) => Number(match[1])),
  }));
  assert.deepEqual(bands, [
    { level: "expert", name: "Expert", rows: [5] },
    { level: "hard", name: "Hard", rows: [6, 7, 8, 9] },
    { level: "medium", name: "Medium", rows: [10, 11, 12, 13] },
    { level: "easy", name: "Easy", rows: [14, 15, 16, 17] },
    { level: "beginner", name: "Beginner", rows: [18] },
  ]);
  assert.match(html, /aria-label="6 total dots, Hard: 1 solve"/);
  assert.match(html, /aria-label="7 total dots, Hard: 1 solve"/);
  assert.match(html, /aria-label="10 total dots, Medium: 1 solve"/);
  assert.match(html, /aria-label="18 total dots, Beginner: 1 solve"/);
  assert.match(html, /aria-label="8 total dots, Hard: 0 solves">\s*<span class="dot-axis">8<\/span>\s*<div class="bar-track"><\/div>/);
  assert.doesNotMatch(html, /<span>0<\/span>/);
});

test("invalid attempt history is reported and never overwritten", () => {
  const key = "squaroku-attempts-v1";
  const store = new Map([[key, "{invalid"]]);
  const session = startGame("#1", store);
  session.click("#hintBtn");
  session.click("#statsBtn");
  assert.match(session.document.querySelector("#statsPage").innerHTML, /Statistics are unavailable/);
  assert.match(session.document.querySelector("#toast").textContent, /Attempt history could not be loaded/);
  assert.equal(store.get(key), "{invalid");
});

test("statistics start at zero and storage write failures are reported", () => {
  const key = "squaroku-attempts-v1";
  const store = new Map();
  const session = startGame("#1", store);
  session.click("#statsBtn");
  const page = session.document.querySelector("#statsPage");
  assert.equal(page.hidden, false);
  assert.equal(session.document.querySelector("#play").hidden, true);
  assert.equal(session.document.querySelector("#overlay").classList.contains("show"), false);
  assert.match(page.innerHTML, /<b>0<\/b><span>Tried/);
  assert.match(page.innerHTML, /<b>0%<\/b><span>Solve rate/);
  assert.match(page.innerHTML, /<b>0<\/b><span>Current streak/);
  assert.doesNotMatch(page.innerHTML, /<button class="home-stats/);
  assert.match(page.innerHTML, /Solve a Squaroku to start your chart/);
  session.press("Escape");
  assert.equal(page.hidden, true);
  assert.equal(session.document.querySelector("#play").hidden, false);
  store.set = (name, value) => {
    if (name === key) throw new Error("Storage unavailable");
    return Map.prototype.set.call(store, name, value);
  };
  session.move(session.game.pieces[0], 0, 0);
  assert.match(session.document.querySelector("#toast").textContent, /Attempt history could not be saved/);
  assert.equal(store.has(key), false);
});

test("extra dots are capped at 18 including original clues", () => {
  const session = startGame("#1");
  const initial = session.game.CLUES.length;
  for (let i = initial; i < 18; i++) session.click("#hintBtn");
  assert.equal(session.game.CLUES.length, 18);
  assert.equal(session.document.querySelector("#dotCount").textContent, String(18 - initial));
  assert.equal(session.document.querySelector("#hintBtn").disabled, true);
  assert.match(session.document.querySelector("#hintBtn").attributes["aria-label"], /^Maximum dots reached; /);
  assert.match(session.document.querySelector("#dotAnnouncement").textContent, /maximum dots reached$/);
  session.click("#hintBtn");
  assert.equal(session.game.CLUES.length, 18);
});

test("stuck reminder appears after repeated non-progress moves only before adding a dot", () => {
  const store = new Map([["squaroku-hide-rotation-tip", "1"]]);
  const stuck = startGame("#1", store);
  for (let i = 0; i < 8; i++) stuck.move(stuck.game.pieces[0], 0, i % 2);
  assert.match(stuck.document.querySelector("#toast").textContent, /Stuck\? Tap Hint for an extra dot/);
  const helped = startGame("#2", store);
  helped.click("#hintBtn");
  for (let i = 0; i < 8; i++) helped.move(helped.game.pieces[0], 0, i % 2);
  assert.doesNotMatch(helped.document.querySelector("#toast").textContent, /Stuck/);
});

test("opening the site shows a home screen with today's puzzle, the next puzzle and stats", () => {
  const store = new Map([["squaroku-hide-rotation-tip", "1"]]);
  const clock = { now: new Date(2026, 11, 16, 12).getTime() }; // Daily #3
  const events = [];
  const home = startGame("", store, { clock });
  const { document } = home;
  assert.equal(document.querySelector("#play").hidden, true);
  assert.equal(document.querySelector("#timerWrap").hidden, true);
  assert.equal(document.querySelector("#homeMenuBtn").hidden, true);
  assert.equal(document.querySelector("#newGameBtn").hidden, true);
  const html = document.querySelector("#home").innerHTML;
  assert.match(html, /Cover each dot with the piece of the same colour\. Fill the square\./);
  assert.match(html, />Play today<\/span>\s*<span class="tile-sub">Daily #3 · /);
  assert.doesNotMatch(html, /Guided Beginner|Try Beginner|practiceBtn/);
  assert.match(html, /Play anytime/);
  assert.doesNotMatch(html, /tile-badge/);
  assert.equal(html.match(/tile-arrow/g).length, 3);
  assert.doesNotMatch(html, /home-stats/);
  assert.equal(store.has("squaroku-attempts-v1"), false);
  assert.match(html, />Squaroku #1</);
  home.window.gtag = (...args) => args[0] === "event" && events.push(JSON.parse(JSON.stringify(args.slice(1))));
  home.click("#homeDailyBtn");
  assert.equal(String(home.location.href), "https://example.test/?difficulty=beginner#daily-3");
  assert.deepEqual(events.at(-1), ["home_action", { platform: "web", signed_in: "no", action: "daily", difficulty: "beginner" }]);
  const board = startGame(home.location.search + home.location.hash, store, { clock });
  const level = board.document.querySelector("#difficultySelect");
  level.value = "easy";
  level.onchange();
  assert.equal(board.location.href, "https://example.test/?difficulty=easy#daily-3");

  solveGame(startGame("?difficulty=easy#daily-3", store, { clock }));
  solveGame(startGame("?difficulty=easy#1", store, { clock }));
  const back = startGame("", store, { clock });
  const again = back.document.querySelector("#home").innerHTML;
  assert.match(again, /Welcome back!/);
  assert.match(again, /🌍 Everyone · [^<]*<\/span><\/span>\s*<span class="solved-pill">/);
  assert.match(again, /🔥<\/i><b>1<\/b><span>Current streak/);
  assert.equal(again.match(/tile-arrow/g).length, 2);
  assert.match(again, /Daily Squaroku<\/span>\s*<div><i[^>]*><svg class="tick"[\s\S]*?<\/svg><\/i><b>1<\/b><span>Solved<\/span><\/div>\s*<div><i[^>]*>(?:<svg class="tick"[\s\S]*?<\/svg>|[^<]*)<\/i><b>1<\/b><span>Current streak<\/span><\/div>\s*<div><i[^>]*>(?:<svg class="tick"[\s\S]*?<\/svg>|[^<]*)<\/i><b>1<\/b><span>Max streak/);
  assert.match(again, /Anytime Squaroku<\/span>\s*<div><i[^>]*>🧩<\/i><b>1<\/b><span>Tried<\/span><\/div>\s*<div><i[^>]*>(?:<svg class="tick"[\s\S]*?<\/svg>|[^<]*)<\/i><b>1<\/b><span>Solved<\/span><\/div>\s*<div><i[^>]*>(?:<svg class="tick"[\s\S]*?<\/svg>|[^<]*)<\/i><b>100%<\/b>/);
  const tried = startGame("?difficulty=easy#2", store, { clock });
  tried.click("#hintBtn");
  tried.click("#startOverBtn");
  tried.click("#hintBtn");
  assert.match(startGame("", store, { clock }).document.querySelector("#home").innerHTML,
    /<b>2<\/b><span>Tried<\/span><\/div>\s*<div><i[^>]*>(?:<svg class="tick"[\s\S]*?<\/svg>|[^<]*)<\/i><b>1<\/b><span>Solved<\/span><\/div>\s*<div><i[^>]*>(?:<svg class="tick"[\s\S]*?<\/svg>|[^<]*)<\/i><b>50%<\/b>/);
  assert.match(again, />Squaroku #2</);

  assert.doesNotMatch(again, /homeLevel|Level</);
  back.click("#homeNextBtn");
  assert.equal(String(back.location.href), "https://example.test/?difficulty=easy#2");
  assert.doesNotMatch(again, /homeBeginnerBtn|practiceBtn/);
  assert.equal(homeNext("", new Map()), "https://example.test/?difficulty=beginner#1");
  assert.equal(homeNext("", new Map([["squaroku-difficulty-v1", "medium"]])), "https://example.test/?difficulty=medium#1");
});

test("Home safely leaves an unfinished game and offers Resume at the original level", () => {
  const store = new Map([["squaroku-hide-rotation-tip", "1"]]);
  const game = startGame("?difficulty=medium#4", store);
  assert.equal(game.document.querySelector("#home").hidden, true);
  assert.equal(game.document.querySelector("#homeMenuBtn").hidden, false);
  game.click("#hintBtn");
  game.window.confirm = () => false;
  game.click("#homeMenuBtn");
  assert.equal(String(game.location.href), "https://example.test/");
  const home = startGame("", store);
  assert.match(home.document.querySelector("#home").innerHTML, /Resume Squaroku #4 · Medium/);
  home.click("#resumeBtn");
  assert.equal(home.location.href, "https://example.test/?difficulty=medium#4");

  const solved = startGame("?difficulty=medium#5", store);
  solveGame(solved);
  solved.runTimeout(900);
  solved.click("#resultHomeBtn");
  assert.equal(String(solved.location.href), "https://example.test/");
});

test("touchscreen visitors can open Daily and Anytime before the install link appears", () => {
  const options = {
    clock: { now: new Date(2026, 11, 16, 12).getTime() },
    globals: { matchMedia: (query) => ({ matches: query === "(pointer: coarse)" }) },
  };
  const store = new Map();
  for (const [id, hash] of [["#homeDailyBtn", "#daily-3"], ["#homeNextBtn", "#1"]]) {
    const home = startGame("", store, options);
    assert.equal(home.document.querySelector("#homeInstallBtn"), null);
    home.click(id);
    assert.equal(home.location.hash, hash);
    const puzzle = startGame(home.location.search + home.location.hash, store, options);
    puzzle.move(puzzle.game.pieces[0], 0, 0);
    assert.equal(puzzle.game.state, "running");
    assert.ok(puzzle.game.pieces[0].pos);
  }
});

test("Add to Home Screen shows steps for the player's phone, and is hidden in the app and once installed", () => {
  const iphone = {
    navigator: { userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/604.1" },
    matchMedia: (query) => ({ matches: query === "(pointer: coarse)" }),
  };
  const fresh = startGame("", new Map(), { globals: iphone });
  assert.doesNotMatch(fresh.document.querySelector("#home").innerHTML, /homeInstallBtn/);
  const web = startGame("", new Map([["squaroku-completed-puzzles-v1", '{"classic:3:1":true,"classic:3:2":true}']]), { globals: iphone });
  assert.equal(web.document.querySelector("#installBtn").hidden, false);
  assert.match(web.document.querySelector("#home").innerHTML, /id="homeInstallBtn"/);
  web.click("#homeInstallBtn");
  const steps = web.document.querySelector("#modal").innerHTML;
  assert.match(steps, /Add to Home Screen/);
  assert.match(steps, /Tap <b>Share<\/b>/);

  const desktop = startGame("", new Map(), { globals: { navigator: { userAgent: "Mozilla/5.0 (Windows NT 10.0) Chrome/130" } } });
  assert.doesNotMatch(desktop.document.querySelector("#home").innerHTML, /homeInstallBtn/);
  let prompted = 0;
  desktop.window.dispatch("beforeinstallprompt", { preventDefault() {}, prompt() { prompted++; }, userChoice: Promise.resolve({ outcome: "accepted" }) });
  desktop.click("#installBtn");
  assert.equal(prompted, 1);

  const installed = startGame("", new Map(), { globals: { navigator: { ...iphone.navigator, standalone: true }, matchMedia: iphone.matchMedia } });
  assert.equal(installed.document.querySelector("#installBtn").hidden, true);
  assert.doesNotMatch(installed.document.querySelector("#home").innerHTML, /homeInstallBtn/);
  const events = [];
  installed.window.gtag = (...args) => args[0] === "event" && events.push(args[2]);
  installed.click("#homeDailyBtn");
  assert.equal(events.at(-1).platform, "home-screen");

  assert.equal(startGame("", new Map(), { app: true }).document.querySelector("#installBtn").hidden, true);
});

test("solve time pauses while hidden, shows on results and Statistics, and is shared only when the clock was shown", async () => {
  const store = new Map([["squaroku-colorblind", "0"], ["squaroku-hide-rotation-tip", "1"], ["squaroku-show-clock", "1"]]);
  const first = startGame("?difficulty=easy#1", store);
  const clock = first.document.querySelector("#clock");
  assert.equal(clock.hidden, false);
  assert.equal(clock.textContent, "0:00");
  first.click("#hintBtn");
  first.advanceTime(30000);
  first.document.hidden = true;
  first.fire("visibilitychange");
  first.advanceTime(600000);
  first.document.hidden = false;
  first.fire("visibilitychange");
  first.advanceTime(44000);
  first.click("#startOverBtn");
  first.fire("visibilitychange");
  assert.equal(clock.textContent, "1:14");
  solveGame(first);
  assert.equal(clock.hidden, true);
  first.runTimeout(900);
  assert.match(first.document.querySelector("#modal").innerHTML, /⏱<\/span> 1:14<\/p>/);
  await first.click("#shareBtn");
  assert.match(first.getShared(), / · ⏱ 1:14\n/);
  const saved = JSON.parse(store.get("squaroku-attempts-v1"))[0];
  assert.deepEqual([saved.seconds, saved.countsForTime, saved.clockShown], [74, true, true]);

  store.set("squaroku-show-clock", "0");
  const second = startGame("?difficulty=easy#2", store);
  assert.equal(second.document.querySelector("#clock").hidden, true);
  second.click("#hintBtn");
  second.advanceTime(20000);
  solveGame(second);
  second.runTimeout(900);
  assert.match(second.document.querySelector("#modal").innerHTML, /0:20 <span class="new-best">New best time!/);
  await second.click("#shareBtn");
  assert.doesNotMatch(second.getShared(), /⏱/);
  second.click("#resultStatsBtn");
  assert.match(second.document.querySelector("#statsPage").innerHTML, /Easy<\/span>\s*<b role="cell">0:20<\/b><span role="cell">0:47<\/span><span role="cell">2</);

  const replay = startGame("?difficulty=easy#2", store);
  replay.click("#playAgainBtn");
  replay.click("#hintBtn");
  replay.advanceTime(5000);
  solveGame(replay);
  replay.runTimeout(900);
  assert.doesNotMatch(replay.document.querySelector("#modal").innerHTML, /New best/);
  assert.equal(JSON.parse(store.get("squaroku-attempts-v1")).at(-1).countsForTime, undefined);
});
