const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

function startGame(search, store = new Map()) {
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
  const localStorage = {
    getItem: (key) => store.get(key) || null,
    setItem: (key, value) => store.set(key, value),
  };
  let shared;
  let now = 1000, frame;
  const timeouts = [];
  const context = vm.createContext({
    window, document, location, localStorage, URL, URLSearchParams,
    navigator: { clipboard: { writeText: async (text) => { shared = text; } } },
    performance: { now: () => now },
    requestAnimationFrame: (fn) => { frame = fn; return 1; }, cancelAnimationFrame() { frame = null; },
    setTimeout: (fn, delay) => { timeouts.push({ fn, delay }); return timeouts.length; },
    clearTimeout() {}, console,
  });
  for (const file of ["puzzle.js", "game.js"]) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, "..", file), "utf8"), context, { filename: file });
  }
  const click = (id) => document.querySelector(id).onclick();
  const move = (piece, row, col) => {
    const game = window.__squzzler;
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
    game: window.__squzzler, window, document, location, click, move, tap,
    advanceTime: (ms) => { now += ms; if (frame) { const fn = frame; frame = null; fn(); } },
    runTimeout: (delay) => timeouts.find((timer) => timer.delay === delay).fn(),
    getShared: () => shared,
  };
}

test("blocked drops do not overwrite black cells or displace pieces", () => {
  const { game, click, move } = startGame("?mode=blocked&p=1");
  const [line, square] = game.pieces;
  move(square, 0, 0);
  assert.equal(square.pos.r, 0);
  move(line, 1, 0);
  assert.equal(line.pos, null);
  assert.equal(square.pos.r, 0);
  assert.equal(game.occ[1][2], -2);
  move(line, 0, 0);
  assert.equal(square.pos, null);
  assert.equal(line.pos.r, 0);
  move(line, 1, 0);
  assert.equal(line.pos.r, 0);
  assert.equal(line.pos.c, 0);
  assert.equal(game.occ[1][2], -2);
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
  assert.equal(game.state, "over");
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
  assert.equal(store.get("squzzler-hide-rotation-tip"), "1");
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
  assert.equal(blocked.location.href, "https://example.test/?mode=blocked&p=5");
  blocked.window.confirm = () => true;
  blocked.click("#newGameBtn");
  assert.equal(String(blocked.location.href), "https://example.test/?mode=blocked&p=6");
  blocked.click("#switchModeBtn");
  assert.equal(String(blocked.location.href), "https://example.test/?p=5");

  const classic = startGame("?p=2");
  classic.click("#switchModeBtn");
  assert.equal(String(classic.location.href), "https://example.test/?p=2&mode=blocked");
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
  assert.equal(document.querySelector("#hintBtn").hidden, true);
  runTimeout(900);
  assert.match(document.querySelector("#modal").innerHTML, /VIEW PUZZLE/);
  click("#viewBoardBtn");
  assert.equal(document.querySelector("#overlay").classList.contains("show"), false);
  click("#finishedNewGameBtn");
  assert.equal(String(location.href), "https://example.test/?mode=blocked&p=4");
});

test("after time runs out the finished board offers a new game and replay resets it", () => {
  const { game, click, move, document, runTimeout, advanceTime, location } = startGame("?p=2");
  move(game.pieces[1], 0, 0);
  advanceTime(180000);
  assert.equal(game.state, "over");
  assert.equal(document.querySelector("#finishedNewGameBtn").hidden, false);
  assert.equal(document.querySelector("#hintBtn").hidden, true);
  runTimeout(400);
  click("#viewBoardBtn");
  assert.equal(document.querySelector("#overlay").classList.contains("show"), false);
  click("#finishedNewGameBtn");
  assert.equal(String(location.href), "https://example.test/?p=3");
  click("#againBtn");
  assert.equal(game.state, "ready");
  assert.equal(document.querySelector("#finishedNewGameBtn").hidden, true);
  assert.equal(document.querySelector("#hintBtn").hidden, false);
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
  const key = "squzzler-mode-history-v1";
  const store = new Map();
  for (let count = 1; count <= 20; count++) {
    const session = startGame(`?mode=blocked&p=${count}`, store);
    session.move(session.game.pieces[1], 0, 0);
    session.advanceTime(180000);
    session.runTimeout(400);
    session.click("#nextBtn");
    if (count === 10 || count === 20) {
      assert.match(session.document.querySelector("#modal").innerHTML, /Try a different mode/);
      assert.equal(session.location.href, `https://example.test/?mode=blocked&p=${count}`);
      session.click("#stayModeBtn");
    }
    assert.equal(String(session.location.href), `https://example.test/?mode=blocked&p=${count + 1}`);
    assert.equal(JSON.parse(store.get(key)).count, count);
  }
});

test("trying the other mode resets reminders only when play starts", () => {
  const key = "squzzler-mode-history-v1";
  const store = new Map([[key, JSON.stringify({ mode: "blocked", count: 10, prompted: 0 })]]);
  const reminder = startGame("?mode=blocked&p=11", store);
  reminder.click("#newGameBtn");
  reminder.click("#tryModeBtn");
  assert.equal(String(reminder.location.href), "https://example.test/?p=12");
  const classic = startGame("?p=12", store);
  assert.equal(JSON.parse(store.get(key)).count, 10);
  classic.move(classic.game.pieces[1], 0, 0);
  assert.deepEqual(JSON.parse(store.get(key)), { mode: "classic", count: 0, prompted: 0 });
  classic.advanceTime(180000);
  assert.deepEqual(JSON.parse(store.get(key)), { mode: "classic", count: 1, prompted: 0 });
  const blocked = startGame("?mode=blocked&p=12", store);
  blocked.move(blocked.game.pieces[1], 0, 0);
  blocked.advanceTime(180000);
  assert.deepEqual(JSON.parse(store.get(key)), { mode: "blocked", count: 1, prompted: 0 });
});

test("the time bar moves immediately while points hold for 20 seconds in both modes", () => {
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
    assert.equal(score.textContent, "500");
    advanceTime(79999);
    assert.equal(score.textContent, "1");
    assert.equal(game.state, "running");
    advanceTime(1);
    assert.equal(score.textContent, "0");
    assert.equal(game.state, "over");
  }
});

test("each additional dot costs 100 points and can end the game", () => {
  const { game, document, click, advanceTime } = startGame("?mode=blocked&p=1");
  click("#hintBtn");
  assert.equal(document.querySelector("#timerText").textContent, "900");
  assert.equal(document.querySelector("#timerFill").style.width, "100%");
  advanceTime(10000);
  assert.equal(document.querySelector("#timerText").textContent, "900");
  assert.ok(parseFloat(document.querySelector("#timerFill").style.width) < 100);
  advanceTime(138000);
  assert.equal(document.querySelector("#timerText").textContent, "100");
  click("#hintBtn");
  assert.equal(document.querySelector("#timerText").textContent, "0");
  assert.equal(game.state, "over");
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
  const key = "squzzler-blocked-stats-v1";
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
  assert.equal(document.querySelector("#timerText").textContent, "462");
  const stats = JSON.parse(store.get(key));
  assert.equal(stats.best, 25);
  assert.equal(stats.bestScore, 462);
  assert.equal(stats.played, 5);
  assert.equal(stats.scoredGames, 1);
  assert.equal(stats.totalScore, 462);
  runTimeout(900);
  assert.match(document.querySelector("#modal").innerHTML, /462<\/div><p class="sub">points/);
  assert.match(document.querySelector("#modal").innerHTML, /Best score/);
  assert.match(document.querySelector("#modal").innerHTML, /<b>462<\/b><span>Average score/);
  await click("#shareBtn");
  assert.match(getShared(), /Black Squares #3 ✅ 462 points/);
});

test("average scores include zero-point losses, persist, and stay separate per mode", () => {
  const key = "squzzler-blocked-stats-v1";
  const store = new Map([[key, JSON.stringify({
    played: 8, wins: 4, scoredGames: 2, totalScore: 1001,
  })]]);
  const session = startGame("?mode=blocked&p=1", store);
  session.click("#statsBtn");
  assert.match(session.document.querySelector("#modal").innerHTML, /<b>501<\/b><span>Average score/);
  session.click("#okBtn");
  session.move(session.game.pieces[1], 0, 0);
  session.advanceTime(180000);
  const stats = JSON.parse(store.get(key));
  assert.equal(stats.scoredGames, 3);
  assert.equal(stats.totalScore, 1001);
  const reloaded = startGame("?mode=blocked&p=2", store);
  reloaded.click("#statsBtn");
  assert.match(reloaded.document.querySelector("#modal").innerHTML, /<b>334<\/b><span>Average score/);
  const classic = startGame("?p=1", store);
  classic.click("#statsBtn");
  assert.match(classic.document.querySelector("#modal").innerHTML, /<b>–<\/b><span>Average score/);
});
