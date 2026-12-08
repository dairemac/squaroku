const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

// Black Squares is hidden in production but its code is kept, so tests enable it unless told otherwise.
function startGame(search, store = new Map(), { blackSquares = true } = {}) {
  class Element {
    constructor() {
      this.style = { setProperty() {} };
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
    appendChild(child) { this.children.push(child); }
    remove() {}
    setAttribute(name, value) { this.attributes[name] = String(value); }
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
  const document = {
    querySelector(selector) {
      if (!elements.has(selector)) elements.set(selector, new Element());
      return elements.get(selector);
    },
    createElement() { return new Element(); },
    documentElement: new Element(),
    body: new Element(),
    addEventListener() {},
  };
  document.querySelector("#gameMenu").hidden = true;
  const window = new Element();
  window.confirm = () => true;
  const location = { search, href: `https://example.test/${search}` };
  const history = {
    replaceState(_state, _title, url) {
      location.href = String(url);
      location.search = new URL(location.href).search;
    },
  };
  const localStorage = {
    getItem: (key) => store.has(key) ? store.get(key) : null,
    setItem: (key, value) => store.set(key, value),
  };
  let shared;
  let now = 1000, frame;
  const timeouts = [];
  const context = vm.createContext({
    window, document, location, history, localStorage, URL, URLSearchParams,
    navigator: { clipboard: { writeText: async (text) => { shared = text; } } },
    performance: { now: () => now },
    requestAnimationFrame: (fn) => { frame = fn; return 1; }, cancelAnimationFrame() { frame = null; },
    setTimeout: (fn, delay) => { timeouts.push({ fn, delay }); return timeouts.length; },
    clearTimeout() {}, console,
  });
  for (const file of ["puzzle.js", "game.js"]) {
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
  return {
    game: window.__squaroku, window, document, location, click, move, tap,
    advanceTime: (ms) => { now += ms; if (frame) { const fn = frame; frame = null; fn(); } },
    runTimeout: (delay) => timeouts.find((timer) => timer.delay === delay).fn(),
    getShared: () => shared,
  };
}

test("blocked drops do not overwrite black cells or displace pieces", () => {
  const { game, click, move } = startGame("?mode=blocked&p=1");
  const first = game.pieces[0], firstCells = game.TARGET[0];
  const firstRow = Math.min(...firstCells.map(([r]) => r));
  const firstCol = Math.min(...firstCells.map(([, c]) => c));
  first.cells = firstCells.map(([r, c]) => [r - firstRow, c - firstCol]);
  move(first, firstRow, firstCol);

  const occupied = new Set(firstCells.map(([r, c]) => `${r},${c}`));
  const blocked = game.occ.flatMap((row, r) =>
    row.map((cell, c) => cell === -2 ? [r, c] : null).filter(Boolean));
  let blockedDrop;
  for (const piece of game.pieces.slice(1)) {
    for (const [pieceRow, pieceCol] of piece.cells) {
      for (const [row, col] of blocked) {
        const top = row - pieceRow, left = col - pieceCol;
        const cells = piece.cells.map(([r, c]) => [top + r, left + c]);
        if (cells.every(([r, c]) => r >= 0 && r < game.occ.length
          && c >= 0 && c < game.occ.length && !occupied.has(`${r},${c}`))) {
          blockedDrop = { piece, top, left, row, col };
          break;
        }
      }
      if (blockedDrop) break;
    }
    if (blockedDrop) break;
  }
  assert.ok(blockedDrop);
  move(blockedDrop.piece, blockedDrop.top, blockedDrop.left);
  assert.equal(blockedDrop.piece.pos, null);
  assert.equal(game.occ[blockedDrop.row][blockedDrop.col], -2);
  for (const [r, c] of firstCells) assert.notEqual(game.occ[r][c], -1);
});

test("cancelling a touch drag restores the piece without rotating it", () => {
  const { game, window, move } = startGame("?v=3&p=1");
  const piece = game.pieces[0];
  move(piece, 0, 0);
  const before = JSON.stringify({ pos: piece.pos, cells: piece.cells, occ: game.occ });
  const rect = piece.el.getBoundingClientRect();
  const event = (x, y) => ({
    button: 0, pointerId: 7, pointerType: "touch", clientX: x, clientY: y, preventDefault() {},
  });
  piece.el.dispatch("pointerdown", event(rect.left + 5, rect.top + 5));
  window.dispatch("pointermove", event(rect.left + 60, rect.top + 60));
  window.dispatch("pointercancel", event(rect.left + 60, rect.top + 60));
  assert.equal(JSON.stringify({ pos: piece.pos, cells: piece.cells, occ: game.occ }), before);
  assert.equal(piece.el.classList.contains("dragging"), false);
});

test("Black Squares layouts vary by puzzle and remain reproducible and solvable", () => {
  const normalize = (cells) => {
    const minRow = Math.min(...cells.map(([r]) => r));
    const minCol = Math.min(...cells.map(([, c]) => c));
    return cells.map(([r, c]) => `${r - minRow},${c - minCol}`).sort().join(";");
  };
  const layouts = new Set();
  for (const number of [...Array.from({ length: 20 }, (_, i) => i + 1), 1234]) {
    const search = `?mode=blocked&p=${number}`;
    const { game } = startGame(search);
    const blocked = game.occ.flat().map((v, i) => v === -2 ? i : -1).filter((i) => i >= 0);
    assert.equal(blocked.length, 8);
    assert.equal(game.pieces.length, 7);
    const filled = new Set(blocked);
    game.pieces.forEach((piece, i) => {
      const target = game.TARGET[i];
      assert.equal(target.length, 4);
      let orientation = piece.def.cells;
      const shapes = new Set();
      for (let turn = 0; turn < 4; turn++) {
        shapes.add(normalize(orientation));
        orientation = orientation.map(([r, c]) => [c, -r]);
      }
      assert.ok(shapes.has(normalize(target)));
      target.forEach(([r, c]) => {
        const index = r * 6 + c;
        assert.ok(!filled.has(index));
        filled.add(index);
        assert.equal(game.ANSWER.owner[index], i);
      });
    });
    assert.equal(filled.size, 36);
    game.CLUES.forEach((clue) => assert.ok(!blocked.includes(clue.i)));
    if (number <= 20) layouts.add(blocked.join(","));
    if (number === 1234) {
      const repeat = startGame(search).game;
      assert.equal(JSON.stringify(repeat.occ), JSON.stringify(game.occ));
      assert.equal(JSON.stringify(repeat.ANSWER), JSON.stringify(game.ANSWER));
    }
  }
  assert.equal(layouts.size, 20);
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
  assert.equal(first.location.href, "https://example.test/?v=3&p=2");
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
    assert.equal(new URL(legacy.location.href).searchParams.get("v"), "3");
    assert.doesNotMatch(legacy.document.querySelector("#puzzleNumber").textContent, /Original/);
  }
});

test("varied puzzles have reproducible piece sets and a unique clue solution", () => {
  for (const mode of ["classic", "blocked"]) {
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

test("legacy completion records do not count as completed current-version puzzles", () => {
  const store = new Map([
    ["squaroku-completed-puzzles-v1", JSON.stringify({ "classic:2:1": true })],
  ]);
  const old = startGame("?v=2&p=1", store);
  assert.equal(new URL(old.location.href).searchParams.get("v"), "3");
  assert.equal(old.document.querySelector("#puzzleStatus").hidden, true);
  old.click("#newGameBtn");
  assert.equal(String(old.location.href), "https://example.test/?v=3&p=2");
  const home = startGame("", store);
  assert.equal(home.location.href, "https://example.test/?v=3&p=1");
  assert.equal(home.document.querySelector("#puzzleStatus").hidden, true);
  assert.deepEqual(JSON.parse(store.get("squaroku-completed-puzzles-v1")), { "classic:2:1": true });
});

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

test("solved puzzle history resumes at an unsolved puzzle and supports replay and browsing", () => {
  const store = new Map([["squaroku-hide-rotation-tip", "1"]]);
  const first = startGame("?v=3&p=1", store);
  assert.equal(first.document.querySelector("#puzzleNumber").textContent, "Puzzle #1");
  assert.equal(first.document.querySelector("#puzzleStatus").hidden, true);
  assert.equal(first.document.querySelector("#prevPuzzleBtn").disabled, true);
  solveGame(first);
  assert.equal(first.document.querySelector("#puzzleStatus").hidden, false);
  assert.deepEqual(JSON.parse(store.get("squaroku-completed-puzzles-v1")), { "classic:3:1": true });

  const home = startGame("", store);
  assert.equal(home.location.href, "https://example.test/?v=3&p=2");
  assert.equal(home.document.querySelector("#puzzleStatus").hidden, true);
  home.click("#prevPuzzleBtn");
  assert.equal(String(home.location.href), "https://example.test/?v=3&p=1");
  const replay = startGame("?v=3&p=1", store);
  assert.equal(replay.document.querySelector("#puzzleStatus").hidden, false);
  assert.equal(replay.game.state, "ready");
  replay.click("#nextPuzzleBtn");
  assert.equal(String(replay.location.href), "https://example.test/?v=3&p=2");

  solveGame(startGame("?v=3&p=2", store));
  const unfinished = startGame("?v=3&p=3", store);
  unfinished.move(unfinished.game.pieces[0], 0, 0);
  unfinished.advanceTime(600000);
  assert.equal(unfinished.game.state, "running");
  assert.equal(unfinished.document.querySelector("#puzzleStatus").hidden, true);
  assert.equal(startGame("", store).location.href, "https://example.test/?v=3&p=3");
  assert.equal(startGame("?mode=blocked", store).location.href, "https://example.test/?mode=blocked&v=3&p=1");
});

test("browsing confirms before abandoning an active puzzle", () => {
  const session = startGame("?v=3&p=2");
  session.move(session.game.pieces[0], 0, 0);
  session.window.confirm = () => false;
  session.click("#prevPuzzleBtn");
  assert.equal(session.location.href, "https://example.test/?v=3&p=2");
  session.window.confirm = () => true;
  session.click("#prevPuzzleBtn");
  assert.equal(String(session.location.href), "https://example.test/?v=3&p=1");
});

test("solves in another open tab are retained and shared links include the puzzle version", async () => {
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
  assert.match(second.getShared(), /https:\/\/example\.test\/\?v=3&p=2/);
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
  assert.equal(String(first.location.href), "https://example.test/?v=3&p=2");
  const home = startGame("", store);
  assert.equal(home.location.href, "https://example.test/?v=3&p=1");
  solveGame(home);
  assert.equal(startGame("", store).location.href, "https://example.test/?v=3&p=2");
  assert.equal(startGame("?v=3&p=2", store).document.querySelector("#puzzleStatus").hidden, true);
  assert.equal(startGame("?v=3&p=99", store).document.querySelector("#puzzleStatus").hidden, false);
  assert.equal(startGame("?mode=blocked&p=2", store).document.querySelector("#puzzleStatus").hidden, true);
  const second = startGame("?v=3&p=2", store);
  second.click("#newGameBtn");
  assert.equal(String(second.location.href), "https://example.test/?v=3&p=4");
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
  assert.equal(session.location.href, "https://example.test/?v=3&p=2");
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
    const { game, click } = startGame(search);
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
    assert.equal(clue.el.textContent, "○");
    assert.equal(clue.el.classList.contains("ok"), true);
    assert.equal(clue.el.classList.contains("bad"), false);
    click("#cbBtn");
    assert.equal(clue.el.textContent, "○");
  }
});

test("rotation reminder pauses the game after five different pieces", () => {
  for (const search of ["?p=1", "?mode=blocked&p=1"]) {
    const { game, document, click, move, advanceTime } = startGame(search);
    const overlay = document.querySelector("#overlay");
    const score = document.querySelector("#timerText");
    const bar = document.querySelector("#timerFill");
    for (let i = 0; i < 4; i++) move(game.pieces[i], 0, 0);
    move(game.pieces[0], 0, 0);
    assert.equal(overlay.classList.contains("show"), false);
    advanceTime(60000);
    move(game.pieces[4], 0, 0);
    assert.equal(overlay.classList.contains("show"), true);
    assert.match(document.querySelector("#modal").innerHTML, /Rotate pieces/);
    assert.equal(document.querySelector("#app").inert, true);
    const scoreAtPause = score.textContent, barAtPause = bar.style.width;
    const clueCount = game.CLUES.length;
    click("#hintBtn");
    move(game.pieces[5], 0, 0);
    assert.equal(game.CLUES.length, clueCount);
    assert.equal(game.pieces[5].pos, null);
    advanceTime(240000);
    assert.equal(score.textContent, scoreAtPause);
    assert.equal(bar.style.width, barAtPause);
    assert.equal(game.state, "running");
    click("#rotationTipOk");
    assert.equal(document.querySelector("#app").inert, false);
    assert.equal(overlay.classList.contains("show"), false);
    assert.equal(score.textContent, scoreAtPause);
    advanceTime(1600);
    assert.ok(Number(score.textContent) < Number(scoreAtPause));
    move(game.pieces[5], 0, 0);
    assert.equal(overlay.classList.contains("show"), false);
  }
});

test("dismissing the reminder via its backdrop resumes the timer", () => {
  const { game, document, move, advanceTime } = startGame("?p=1");
  for (let i = 0; i < 5; i++) move(game.pieces[i], 0, 0);
  const overlay = document.querySelector("#overlay");
  advanceTime(240000);
  overlay.dispatch("click", { target: overlay });
  assert.equal(overlay.classList.contains("show"), false);
  assert.equal(document.querySelector("#app").inert, false);
  advanceTime(180000);
  assert.equal(game.state, "running");
  assert.equal(document.querySelector("#timerText").textContent, "500");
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
    assert.equal(placement.clue.el.textContent, "○");
    assert.equal(game.state, "running");
  }
});

test("menu opens statistics and navigates to the next puzzle or other mode", () => {
  const blocked = startGame("?mode=blocked&p=5");
  blocked.click("#menuBtn");
  assert.equal(blocked.document.querySelector("#gameMenu").hidden, false);
  assert.equal(blocked.document.querySelector("#menuBtn").attributes["aria-expanded"], "true");
  blocked.click("#statsBtn");
  assert.match(blocked.document.querySelector("#modal").innerHTML, /Statistics/);
  assert.equal(blocked.document.querySelector("#gameMenu").hidden, true);
  blocked.click("#okBtn");
  blocked.move(blocked.game.pieces[1], 0, 0);
  blocked.window.confirm = () => false;
  blocked.click("#switchModeBtn");
  assert.equal(blocked.location.href, "https://example.test/?mode=blocked&p=5&v=3");
  blocked.window.confirm = () => true;
  blocked.click("#newGameBtn");
  assert.equal(String(blocked.location.href), "https://example.test/?mode=blocked&p=6&v=3");
  blocked.click("#switchModeBtn");
  assert.equal(String(blocked.location.href), "https://example.test/?p=5&v=3");

  const classic = startGame("?p=2");
  classic.click("#switchModeBtn");
  assert.equal(String(classic.location.href), "https://example.test/?p=2&v=3&mode=blocked");
  assert.equal(classic.game.pieces.length, 9);
});

test("solving Black Squares keeps all blocked cells and wins", () => {
  const { game, click, move, document, location, runTimeout } = startGame("?mode=blocked&p=3");
  assert.equal(document.querySelector("#finishedNewGameBtn").hidden, true);
  game.pieces.forEach((piece, i) => {
    const cells = game.TARGET[i];
    const row = Math.min(...cells.map(([r]) => r));
    const col = Math.min(...cells.map(([, c]) => c));
    piece.cells = cells.map(([r, c]) => [r - row, c - col]);
    move(piece, row, col);
    if (document.querySelector("#overlay").classList.contains("show")) click("#rotationTipOk");
  });
  assert.equal(game.state, "won");
  assert.equal(game.occ.flat().filter((v) => v === -2).length, 8);
  assert.equal(document.querySelector("#finishedNewGameBtn").hidden, false);
  assert.equal(document.querySelector("#tools").hidden, true);
  runTimeout(900);
  assert.match(document.querySelector("#modal").innerHTML, /VIEW PUZZLE/);
  click("#viewBoardBtn");
  assert.equal(document.querySelector("#overlay").classList.contains("show"), false);
  click("#finishedNewGameBtn");
  assert.equal(String(location.href), "https://example.test/?mode=blocked&p=4&v=3");
});

test("a finished board offers a new game or a replay", () => {
  const session = startGame("?p=2");
  const { game, click, document, runTimeout, location, move } = session;
  solveGame(session);
  assert.equal(document.querySelector("#finishedNewGameBtn").hidden, false);
  assert.equal(document.querySelector("#tools").hidden, true);
  runTimeout(900);
  click("#viewBoardBtn");
  assert.equal(document.querySelector("#overlay").classList.contains("show"), false);
  click("#finishedNewGameBtn");
  assert.equal(String(location.href), "https://example.test/?p=3&v=3");
  click("#againBtn");
  assert.equal(game.state, "ready");
  assert.equal(document.querySelector("#finishedNewGameBtn").hidden, true);
  assert.equal(document.querySelector("#tools").hidden, false);
  assert.equal(document.querySelector("#dotCost").textContent, "−150");
  for (const i of [0, 2, 3, 4]) move(game.pieces[i], 0, 0);
  assert.equal(document.querySelector("#overlay").classList.contains("show"), false);
  move(game.pieces[5], 0, 0);
  assert.equal(document.querySelector("#overlay").classList.contains("show"), true);
});
test("games open ready without a splash and instructions remain in the menu", () => {
  for (const search of ["?p=1", "?mode=blocked&p=1"]) {
    const { game, document, click, move } = startGame(search);
    assert.equal(game.state, "ready");
    assert.equal(document.querySelector("#overlay").classList.contains("show"), false);
    click("#newGameBtn");
    assert.equal(game.state, "ready");
    click("#helpBtn");
    assert.match(document.querySelector("#modal").innerHTML, /How to play/);
    click("#okBtn");
    move(game.pieces[1], 0, 0);
    assert.equal(game.state, "running");
  }
});

test("header help button opens instructions before and during play", () => {
  for (const search of ["?p=1", "?mode=blocked&p=1"]) {
    const { game, document, click, move } = startGame(search);
    click("#helpIconBtn");
    assert.match(document.querySelector("#modal").innerHTML, /How to play/);
    click("#okBtn");
    move(game.pieces[1], 0, 0);
    assert.equal(game.state, "running");
    click("#helpIconBtn");
    assert.match(document.querySelector("#modal").innerHTML, /How to play/);
    assert.equal(game.state, "running");
    click("#okBtn");
    assert.equal(game.state, "running");
  }
});

test("mode reminders recur every ten completed games and keep the mode when declined", () => {
  const key = "squaroku-mode-history-v1";
  const store = new Map();
  for (let count = 1; count <= 20; count++) {
    const session = startGame(`?mode=blocked&p=${count}`, store);
    solveGame(session);
    session.runTimeout(900);
    session.click("#nextBtn");
    if (count === 10 || count === 20) {
      assert.match(session.document.querySelector("#modal").innerHTML, /Try a different mode/);
      assert.equal(session.location.href, `https://example.test/?mode=blocked&p=${count}&v=3`);
      session.click("#stayModeBtn");
    }
    assert.equal(String(session.location.href), `https://example.test/?mode=blocked&p=${count + 1}&v=3`);
    assert.equal(JSON.parse(store.get(key)).count, count);
  }
});

test("trying the other mode resets reminders only when play starts", () => {
  const key = "squaroku-mode-history-v1";
  const store = new Map([[key, JSON.stringify({ mode: "blocked", count: 10, prompted: 0 })]]);
  const reminder = startGame("?mode=blocked&p=11", store);
  reminder.click("#newGameBtn");
  reminder.click("#tryModeBtn");
  assert.equal(String(reminder.location.href), "https://example.test/?p=12&v=3");
  const classic = startGame("?p=12", store);
  assert.equal(JSON.parse(store.get(key)).count, 10);
  classic.move(classic.game.pieces[1], 0, 0);
  assert.deepEqual(JSON.parse(store.get(key)), { mode: "classic", count: 0, prompted: 0 });
  solveGame(classic);
  assert.deepEqual(JSON.parse(store.get(key)), { mode: "classic", count: 1, prompted: 0 });
  solveGame(startGame("?mode=blocked&p=12", store));
  assert.deepEqual(JSON.parse(store.get(key)), { mode: "blocked", count: 1, prompted: 0 });
});

test("points hold for 20 seconds, then drain to 500 with no time limit, in both modes", () => {
  for (const search of ["?p=1", "?mode=blocked&p=1"]) {
    const { game, document, move, advanceTime } = startGame(search);
    const score = document.querySelector("#timerText");
    assert.equal(score.textContent, "1000");
    move(game.pieces[1], 0, 0);
    advanceTime(10000);
    assert.equal(score.textContent, "1000");
    assert.ok(parseFloat(document.querySelector("#timerFill").style.width) < 100);
    advanceTime(10000);
    assert.equal(score.textContent, "1000");
    advanceTime(1);
    assert.equal(score.textContent, "999");
    advanceTime(79999);
    assert.equal(score.textContent, "750");
    advanceTime(80000);
    assert.equal(score.textContent, "500");
    advanceTime(3600000);
    assert.equal(score.textContent, "500");
    assert.equal(game.state, "running");
  }
});
test("extra dots cost less each time, stop at 18 in total and never drop the score below 100", () => {
  const { game, document, click, advanceTime } = startGame("?p=1");
  const score = document.querySelector("#timerText");
  const cost = document.querySelector("#dotCost");
  const initial = game.CLUES.length;
  assert.equal(cost.textContent, "−150");
  click("#hintBtn");
  assert.equal(score.textContent, "850");
  assert.equal(cost.textContent, "−80");
  assert.equal(document.querySelector("#hintBtn").attributes["aria-label"], "Add a clue dot for 80 points");
  assert.equal(document.querySelector("#timerFill").style.width, "100%");
  for (const [expected, next] of [["770", "−50"], ["720", "−30"], ["690", "−10"], ["680", "−10"]]) {
    click("#hintBtn");
    assert.equal(score.textContent, expected);
    assert.equal(cost.textContent, next);
  }
  while (game.CLUES.length < 18) click("#hintBtn");
  assert.equal(document.querySelector("#hintBtn").disabled, true);
  assert.equal(cost.textContent, "max");
  click("#hintBtn");
  assert.equal(game.CLUES.length, 18);
  const penalty = [150, 80, 50, 30].concat(Array(14).fill(10)).slice(0, 18 - initial).reduce((a, b) => a + b);
  assert.equal(score.textContent, String(1000 - penalty));
  advanceTime(3600000);
  assert.equal(score.textContent, String(Math.max(100, 500 - penalty)));
  assert.equal(game.state, "running");
});
test("only newly added dots shimmer briefly", () => {
  const { game, click, runTimeout } = startGame("?v=3&p=1");
  assert.ok(game.CLUES.every((cl) => !cl.el.classList.contains("shimmer")));
  const initial = game.CLUES.length;
  click("#hintBtn");
  assert.equal(game.CLUES.length, initial + 1);
  const added = game.CLUES[initial];
  assert.equal(added.el.classList.contains("shimmer"), true);
  assert.ok(game.CLUES.slice(0, initial).every((cl) => !cl.el.classList.contains("shimmer")));
  runTimeout(500);
  assert.equal(added.el.classList.contains("shimmer"), false);
});

test("solving during the hold preserves 1000 points", () => {
  const { game, document, click, move, advanceTime } = startGame("?mode=blocked&p=3");
  move(game.pieces[1], 0, 0);
  advanceTime(19000);
  game.pieces.forEach((piece, i) => {
    const cells = game.TARGET[i];
    const row = Math.min(...cells.map(([r]) => r));
    const col = Math.min(...cells.map(([, c]) => c));
    piece.cells = cells.map(([r, c]) => [r - row, c - col]);
    move(piece, row, col);
    if (document.querySelector("#overlay").classList.contains("show")) click("#rotationTipOk");
  });
  assert.equal(game.state, "won");
  assert.equal(document.querySelector("#timerText").textContent, "1000");
  assert.ok(parseFloat(document.querySelector("#timerFill").style.width) < 100);
});

test("winning displays, stores and shares points without overwriting legacy best time", async () => {
  const key = "squaroku-blocked-stats-v1";
  const store = new Map([[key, JSON.stringify({ played: 4, wins: 3, best: 25 })]]);
  const { game, document, click, move, advanceTime, runTimeout, getShared } = startGame("?mode=blocked&p=3", store);
  click("#hintBtn");
  advanceTime(90000);
  game.pieces.forEach((piece, i) => {
    const cells = game.TARGET[i];
    const row = Math.min(...cells.map(([r]) => r));
    const col = Math.min(...cells.map(([, c]) => c));
    piece.cells = cells.map(([r, c]) => [r - row, c - col]);
    move(piece, row, col);
    if (document.querySelector("#overlay").classList.contains("show")) click("#rotationTipOk");
  });
  assert.equal(game.state, "won");
  assert.equal(document.querySelector("#timerText").textContent, "631");
  const stats = JSON.parse(store.get(key));
  assert.equal(stats.best, 25);
  assert.equal(stats.bestScore, 631);
  assert.equal(stats.played, 5);
  assert.equal(stats.scoredGames, 1);
  assert.equal(stats.totalScore, 631);
  runTimeout(900);
  assert.match(document.querySelector("#modal").innerHTML, /631<\/div><p class="sub">points/);
  assert.match(document.querySelector("#modal").innerHTML, /Best score/);
  assert.match(document.querySelector("#modal").innerHTML, /<b>631<\/b><span>Average score/);
  await click("#shareBtn");
  assert.match(getShared(), /Black Squares #3 ✅ 631 points/);
});

test("average scores include legacy zero-point losses, persist, and stay separate per mode", () => {
  const key = "squaroku-blocked-stats-v1";
  const store = new Map([[key, JSON.stringify({
    played: 8, wins: 4, scoredGames: 2, totalScore: 1001,
  })]]);
  const session = startGame("?mode=blocked&p=1", store);
  session.click("#statsBtn");
  assert.match(session.document.querySelector("#modal").innerHTML, /<b>501<\/b><span>Average score/);
  session.click("#okBtn");
  solveGame(session);
  const stats = JSON.parse(store.get(key));
  assert.equal(stats.scoredGames, 3);
  assert.equal(stats.totalScore, 2001);
  const reloaded = startGame("?mode=blocked&p=2", store);
  reloaded.click("#statsBtn");
  assert.match(reloaded.document.querySelector("#modal").innerHTML, /<b>667<\/b><span>Average score/);
  const classic = startGame("?p=1", store);
  classic.click("#statsBtn");
  assert.match(classic.document.querySelector("#modal").innerHTML, /<b>–<\/b><span>Average score/);
});
test("clear board returns placed pieces to the tray and keeps the timer and dots", () => {
  const { game, document, click, move, advanceTime } = startGame("?v=3&p=10");
  const clearBtn = document.querySelector("#clearBtn");
  assert.equal(clearBtn.disabled, true);
  click("#hintBtn");
  const clues = game.CLUES.length;
  const piece = game.pieces[0];
  const cells = game.TARGET[0];
  const row = Math.min(...cells.map(([r]) => r));
  const col = Math.min(...cells.map(([, c]) => c));
  piece.cells = cells.map(([r, c]) => [r - row, c - col]);
  move(piece, row, col);
  if (document.querySelector("#overlay").classList.contains("show")) click("#rotationTipOk");
  assert.ok(piece.pos);
  assert.equal(clearBtn.disabled, false);
  advanceTime(5000);
  const before = document.querySelector("#timerText").textContent;
  click("#clearBtn");
  assert.ok(game.pieces.every((p) => !p.pos));
  assert.ok(game.occ.flat().every((v) => v < 0));
  assert.equal(game.state, "running");
  assert.equal(game.CLUES.length, clues);
  assert.equal(document.querySelector("#timerText").textContent, before);
  assert.equal(clearBtn.disabled, true);
  advanceTime(30000);
  assert.notEqual(document.querySelector("#timerText").textContent, before);
});

test("Black Squares is hidden unless enabled and its links open the normal puzzle", () => {
  const { game, document, location } = startGame("?mode=blocked&p=4", new Map(), { blackSquares: false });
  assert.equal(String(location.href), "https://example.test/?p=4&v=3");
  assert.equal(document.querySelector("#switchModeBtn").hidden, true);
  assert.equal(game.pieces.length, 9);
  assert.ok(game.occ.flat().every((v) => v === -1));
});
