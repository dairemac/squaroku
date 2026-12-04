const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

function startGame(search) {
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
  const store = new Map();
  const localStorage = {
    getItem: (key) => store.get(key) || null,
    setItem: (key, value) => store.set(key, value),
  };
  let now = 1000, frame;
  const timeouts = [];
  const context = vm.createContext({
    window, document, location, localStorage, URL, URLSearchParams,
    navigator: {}, performance: { now: () => now },
    requestAnimationFrame: (fn) => { frame = fn; return 1; }, cancelAnimationFrame() {},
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
  return {
    game: window.__squzzler, window, document, location, click, move,
    advanceTime: (ms) => { now += ms; frame(); },
    runTimeout: (delay) => timeouts.find((timer) => timer.delay === delay).fn(),
  };
}

test("blocked drops do not overwrite black cells or displace pieces", () => {
  const { game, click, move } = startGame("?mode=blocked&p=1");
  click("#startBtn");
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

test("menu opens statistics and navigates to the next puzzle or other mode", () => {
  const blocked = startGame("?mode=blocked&p=5");
  blocked.click("#startBtn");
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
  classic.click("#startBtn");
  classic.click("#switchModeBtn");
  assert.equal(String(classic.location.href), "https://example.test/?p=2&mode=blocked");
  assert.equal(classic.game.pieces.length, 9);
});

test("solving Black Squares keeps all blocked cells and wins", () => {
  const { game, click, move, document, location, runTimeout } = startGame("?mode=blocked&p=3");
  assert.equal(document.querySelector("#finishedNewGameBtn").hidden, true);
  click("#startBtn");
  game.pieces.forEach((piece, i) => {
    const cells = game.TARGET[i];
    const row = Math.min(...cells.map(([r]) => r));
    const col = Math.min(...cells.map(([, c]) => c));
    piece.cells = cells.map(([r, c]) => [r - row, c - col]);
    move(piece, row, col);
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
  click("#startBtn");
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
});
