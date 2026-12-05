(() => {
  "use strict";

  const PUZZLE = window.SQUZZLE_PUZZLE;
  const N = PUZZLE.size;
  const SECONDS = PUZZLE.seconds;
  const MAX_SCORE = 1000;
  const SCORE_HOLD_SECONDS = 20;
  const DOUBLE_TAP_MS = 280;
  const DRAG_THRESHOLD = 6;
  const HINT_PENALTY = 100;
  const CB_KEY = "squzzler-colorblind";
  const ROTATION_TIP_KEY = "squzzler-hide-rotation-tip";
  const MODE_HISTORY_KEY = "squzzler-mode-history-v1";
  const COMPLETED_KEY = "squzzler-completed-puzzles-v1";
  const MAX_PUZZLE_NO = 0x100000000;
  const CURRENT_VERSION = 3;
  const QUERY = new URLSearchParams(location.search);
  const STATS_KEY = QUERY.get("mode") === "blocked" ? "squzzler-blocked-stats-v1" : "squzzler-stats-v1";
  const BLOCKED_MODE = QUERY.get("mode") === "blocked";
  const MODE = BLOCKED_MODE ? "blocked" : "classic";
  const AUTO_PUZZLE = !QUERY.has("p");
  const VERSION = AUTO_PUZZLE ? CURRENT_VERSION : Number(QUERY.get("v") || "1");
  let colorblind = localStorage.getItem(CB_KEY) === "1";
  const pal = (i) => PUZZLE.palettes[colorblind ? "colorblind" : "normal"][i];

  const $ = (s) => document.querySelector(s);
  if ((QUERY.has("v") && !["1", "2", "3"].includes(QUERY.get("v")))
      || (!AUTO_PUZZLE && (!/^[1-9]\d*$/.test(QUERY.get("p"))
        || !Number.isSafeInteger(Number(QUERY.get("p")))
        || (VERSION >= 2 && Number(QUERY.get("p")) > MAX_PUZZLE_NO)))) {
    document.body.textContent = "This puzzle link is invalid or uses an unsupported version.";
    return;
  }
  function loadCompleted() {
    let value;
    try {
      value = JSON.parse(localStorage.getItem(COMPLETED_KEY) || "{}");
      if (!value || Array.isArray(value) || typeof value !== "object"
          || Object.values(value).some((entry) => entry !== true && typeof entry !== "string")) {
        throw new Error("Invalid completed puzzle data");
      }
    } catch (error) {
      console.warn("Could not load completed puzzles", error);
      toast("Completed puzzles could not be loaded");
      return null;
    }
    if (Object.values(value).some((entry) => typeof entry === "string")) {
      value = Object.fromEntries(Object.keys(value).map((key) => [key, true]));
      try {
        localStorage.setItem(COMPLETED_KEY, JSON.stringify(value));
      } catch (error) {
        console.warn("Could not update completed puzzle history", error);
        toast("Completed puzzle history could not be updated");
      }
    }
    return value;
  }
  const completed = loadCompleted() || {};
  const puzzleKey = (mode, version, number) => `${mode}:${version}:${number}`;
  const isCompleted = (mode, version, number) =>
    Object.prototype.hasOwnProperty.call(completed, puzzleKey(mode, version, number));
  const play = $("#play");
  const boardEl = $("#board");
  const trayEl = $("#tray");
  const overlay = $("#overlay");
  const modal = $("#modal");
  const timerFill = $("#timerFill");
  const timerText = $("#timerText");
  const helpBtn = $("#helpBtn");
  const helpIconBtn = $("#helpIconBtn");
  const hintBtn = $("#hintBtn");
  const finishedNewGameBtn = $("#finishedNewGameBtn");

  // ---------- geometry helpers ----------
  const normalize = (cells) => {
    const mr = Math.min(...cells.map((p) => p[0]));
    const mc = Math.min(...cells.map((p) => p[1]));
    return cells.map(([r, c]) => [r - mr, c - mc]);
  };
  // dir = 1 clockwise, -1 counter-clockwise (screen coords: row down, col right)
  const rotateCells = (cells, dir) =>
    normalize(cells.map(([r, c]) => (dir === 1 ? [c, -r] : [-c, r])));
  const dims = (cells) => ({
    h: Math.max(...cells.map((p) => p[0])) + 1,
    w: Math.max(...cells.map((p) => p[1])) + 1,
  });
  const cellKey = (cells) => cells.map(([r, c]) => r * N + c).sort((a, b) => a - b).join(",");

  function orientations(cells) {
    const out = [], seen = new Set();
    let c = normalize(cells);
    for (let k = 0; k < 4; k++) {
      const key = cellKey(c);
      if (!seen.has(key)) { seen.add(key); out.push(c); }
      c = rotateCells(c, 1);
    }
    return out;
  }

  function solve(defs, blocked) {
    const shapes = {};
    defs.forEach((p) => {
      shapes[p.shape] = shapes[p.shape] || { n: 0, orients: orientations(p.cells) };
      shapes[p.shape].n++;
    });
    const g = Array(N * N).fill(false), cur = [], out = [];
    blocked.forEach((i) => (g[i] = true));
    (function go() {
      const i = g.indexOf(false);
      if (i < 0) return out.push(cur.slice());
      const r = Math.floor(i / N), c = i % N;
      for (const s in shapes) {
        const sh = shapes[s];
        if (!sh.n) continue;
        for (const o of sh.orients) {
          const a = o.reduce((m, x) => (x[0] < m[0] || (x[0] === m[0] && x[1] < m[1]) ? x : m));
          const cells = o.map(([y, x]) => [r + y - a[0], c + x - a[1]]);
          if (!cells.every(([y, x]) => y >= 0 && y < N && x >= 0 && x < N && !g[y * N + x])) continue;
          cells.forEach(([y, x]) => (g[y * N + x] = true));
          sh.n--;
          cur.push({ shape: s, key: cellKey(cells), cells });
          go();
          cur.pop();
          sh.n++;
          cells.forEach(([y, x]) => (g[y * N + x] = false));
        }
      }
    })();
    return out;
  }

  function mulberry32(a) {
    return () => {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function shuffle(items, rand) {
    for (let i = items.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [items[i], items[j]] = [items[j], items[i]];
    }
    return items;
  }

  function variedPieces(number, blockedMode, version) {
    const rand = mulberry32(number * 9973 + 193);
    // Alternate square-free and square-containing sets so adjacent puzzles visibly differ.
    const defs = [...new Map(PUZZLE.pieces.map((piece) => [piece.shape, piece])).values()]
      .filter((def) => version !== 3 || number % 2 === 0 || def.shape !== "O");
    const shapes = defs.map((def) => ({ def, count: 0, orients: orientations(def.cells) }));
    const filled = Array(N * N).fill(false), placed = [];
    function fill() {
      const i = filled.indexOf(false);
      if (i < 0) return version !== 3 || number % 2 !== 0 || placed.some((entry) => entry.shape.def.shape === "O");
      const r = Math.floor(i / N), c = i % N, choices = [];
      for (const shape of shapes) {
        if (shape.count >= 2) continue;
        for (const orient of shape.orients) {
          const anchor = orient.reduce((a, b) => b[0] < a[0] || (b[0] === a[0] && b[1] < a[1]) ? b : a);
          const cells = orient.map(([y, x]) => [r + y - anchor[0], c + x - anchor[1]]);
          if (cells.every(([y, x]) => y >= 0 && y < N && x >= 0 && x < N && !filled[y * N + x])) {
            choices.push({ shape, cells });
          }
        }
      }
      for (const choice of shuffle(choices, rand)) {
        choice.cells.forEach(([y, x]) => { filled[y * N + x] = true; });
        choice.shape.count++;
        placed.push(choice);
        if (fill()) return true;
        placed.pop();
        choice.shape.count--;
        choice.cells.forEach(([y, x]) => { filled[y * N + x] = false; });
      }
      return false;
    }
    if (!fill()) throw new Error("Could not generate a solvable puzzle");
    shuffle(placed, rand);
    let omitted = [];
    if (blockedMode) {
      if (version === 3 && number % 2 === 0) {
        omitted = placed.filter((entry) => entry.shape.def.shape !== "O").slice(0, 2);
        for (const entry of omitted) placed.splice(placed.indexOf(entry), 1);
      } else {
        omitted = placed.splice(7);
      }
    }
    return { defs: placed.map((entry) => entry.shape.def), blocked: omitted.flatMap((entry) => entry.cells) };
  }

  const permutations = (a) =>
    a.length <= 1 ? [a] : a.flatMap((x, i) => permutations([...a.slice(0, i), ...a.slice(i + 1)]).map((p) => [x, ...p]));

  function makePuzzle(number, mode, version) {
    const blockedMode = mode === "blocked";
    let defs, blocked;
    if (version >= 2) {
      ({ defs, blocked } = variedPieces(number, blockedMode, version));
    } else {
      defs = blockedMode ? PUZZLE.blockedMode.pieces.map((i) => PUZZLE.pieces[i]) : PUZZLE.pieces;
      blocked = [];
      if (blockedMode) {
        const omitted = new Set(PUZZLE.pieces
          .filter((_, i) => !PUZZLE.blockedMode.pieces.includes(i))
          .map((piece) => piece.shape));
        const patterns = new Map([[cellKey(PUZZLE.blockedMode.blocked), PUZZLE.blockedMode.blocked]]);
        for (const solution of solve(PUZZLE.pieces, new Set())) {
          const cells = solution.filter((piece) => omitted.has(piece.shape)).flatMap((piece) => piece.cells);
          patterns.set(cellKey(cells), cells);
        }
        blocked = [...patterns.values()][(number - 1) % patterns.size];
      }
    }
    const blockedKeys = new Set(blocked.map(([r, c]) => r * N + c));
    const solutions = solve(defs, blockedKeys);
    const byShape = {};
    defs.forEach((p, i) => (byShape[p.shape] = byShape[p.shape] || []).push(i));
    const owners = [];
    for (const sol of solutions) {
      let partial = [Array(N * N).fill(-1)];
      for (const s in byShape) {
        const entries = sol.filter((e) => e.shape === s);
        partial = partial.flatMap((own) =>
          permutations(byShape[s]).map((perm) => {
            const o = own.slice();
            entries.forEach((e, j) => e.cells.forEach(([r, c]) => (o[r * N + c] = perm[j])));
            return o;
          })
        );
      }
      owners.push(...partial);
    }
    if (!owners.length) throw new Error("Generated puzzle has no solution");
    const rand = mulberry32(number * 9973 + 17);
    const owner = owners[Math.floor(rand() * owners.length)];
    const unique = (clues) => owners.filter((o) => clues.every((i) => o[i] === owner[i])).length === 1;
    const order = shuffle([...Array(N * N).keys()].filter((i) => owner[i] !== -1), rand);
    let clues = order.slice();
    for (const i of order) {
      if (clues.length <= PUZZLE.clues) break;
      const without = clues.filter((x) => x !== i);
      if (unique(without)) clues = without;
    }
    return { defs, blocked, blockedKeys, answer: { owner, clues, order } };
  }

  function findUncompleted(mode, start) {
    for (let number = start; number <= MAX_PUZZLE_NO; number++) {
      if (!isCompleted(mode, CURRENT_VERSION, number)) return number;
    }
    throw new Error("No more puzzle numbers are available");
  }

  const PUZZLE_NO = AUTO_PUZZLE ? findUncompleted(MODE, 1) : Number(QUERY.get("p"));
  const { defs: PIECE_DEFS, blocked: BLOCKED_CELLS, blockedKeys: BLOCKED_KEYS, answer: ANSWER } =
    makePuzzle(PUZZLE_NO, MODE, VERSION);
  const PLAYABLE_CELLS = N * N - BLOCKED_CELLS.length;
  if (AUTO_PUZZLE) {
    const canonical = new URL(location.href);
    canonical.searchParams.set("v", String(CURRENT_VERSION));
    canonical.searchParams.set("p", String(PUZZLE_NO));
    history.replaceState(null, "", canonical);
  }

  // ---------- state ----------
  let occ; // occ[r][c] = piece index, -1 (empty), or -2 (blocked)
  let pieces = [];
  let state = "ready"; // ready | running | won | over
  let startTime = 0;
  let pausedAt = null;
  let rotationTipFocus = null;
  let score = MAX_SCORE;
  let rafId = 0;
  let moves = 0;
  let rotations = 0;
  const touchedPieces = new Set();
  let rotationTipSeen = false;
  let hints = 0;
  let L = {}; // layout metrics
  let drag = null;
  let tap = { piece: null, t: 0, timer: 0 };

  // ---------- build DOM ----------
  const boardCells = [];
  for (let r = 0; r < N; r++) {
    boardCells.push([]);
    for (let c = 0; c < N; c++) {
      const d = document.createElement("div");
      d.className = "bcell";
      if (BLOCKED_KEYS.has(r * N + c)) d.classList.add("blocked");
      boardEl.appendChild(d);
      boardCells[r].push(d);
    }
  }

  const slotEls = PIECE_DEFS.map(() => {
    const s = document.createElement("div");
    s.className = "slot";
    trayEl.appendChild(s);
    return s;
  });

  pieces = PIECE_DEFS.map((def, i) => {
    const el = document.createElement("div");
    el.className = "piece";
    el.dataset.shape = def.shape;
    const cellEls = def.cells.map(() => {
      const pc = document.createElement("div");
      pc.className = "pc";
      el.appendChild(pc);
      return pc;
    });
    play.appendChild(el);
    const p = { i, def, cells: normalize(def.cells), pos: null, el, cellEls };
    el.addEventListener("pointerdown", (e) => onPointerDown(e, p));
    el.addEventListener("contextmenu", (e) => e.preventDefault());
    return p;
  });

  // ---------- layout ----------
  function layout() {
    const PW = play.clientWidth;
    const PH = play.clientHeight;
    const gap = 6;
    const trayGap = 12;
    const pieceCount = pieces.length;
    let chosen = null;
    for (let cell = 76; cell >= 22; cell--) {
      const tcell = Math.floor(cell * 0.48);
      const slot = 4 * tcell + 8;
      const boardOuter = N * cell + 12;
      let cols = Math.min(5, Math.floor((PW + gap) / (slot + gap)));
      if (cols < 3 || boardOuter > PW) continue;
      const rows = Math.ceil(pieceCount / cols);
      cols = Math.ceil(pieceCount / rows);
      const total = boardOuter + trayGap + rows * slot + (rows - 1) * gap;
      chosen = { cell, tcell, slot, boardOuter, cols, rows, gap, total };
      if (total <= PH) break;
    }
    const { cell, tcell, slot, boardOuter, cols, rows, total } = chosen;
    const top = Math.max(0, Math.floor((PH - total) / 3));
    const boardLeft = Math.round((PW - boardOuter) / 2);
    document.documentElement.style.setProperty("--cell", cell + "px");
    boardEl.style.left = boardLeft + "px";
    boardEl.style.top = top + "px";

    const trayW = cols * slot + (cols - 1) * gap;
    const trayLeft = Math.round((PW - trayW) / 2);
    const trayTop = top + boardOuter + trayGap;
    trayEl.style.left = trayLeft + "px";
    trayEl.style.top = trayTop + "px";
    trayEl.style.width = trayW + "px";
    trayEl.style.height = rows * slot + (rows - 1) * gap + "px";

    const slots = slotEls.map((s, i) => {
      const row = Math.floor(i / cols);
      const inRow = Math.min(cols, pieceCount - row * cols);
      const rowOffset = ((cols - inRow) * (slot + gap)) / 2;
      const x = rowOffset + (i % cols) * (slot + gap);
      const y = row * (slot + gap);
      s.style.left = x + "px";
      s.style.top = y + "px";
      s.style.width = s.style.height = slot + "px";
      return { x: trayLeft + x, y: trayTop + y };
    });

    L = { cell, tcell, slot, gx: boardLeft + 6, gy: top + 6, boardLeft, boardTop: top, boardOuter, slots };
    pieces.forEach((p) => p !== drag?.piece && render(p));
    CLUES.forEach(positionClue);
  }

  function positionClue(cl) {
    const m = Math.round(L.cell * 0.42);
    const s = cl.el.style;
    s.width = s.height = s.lineHeight = m + "px";
    s.fontSize = Math.round(m * 0.6) + "px";
    s.left = L.gx + cl.c * L.cell + (L.cell - m) / 2 + "px";
    s.top = L.gy + cl.r * L.cell + (L.cell - m) / 2 + "px";
  }

  function paintClue(cl) {
    const { bg, fg, sym } = pal(cl.k);
    cl.el.style.background = bg;
    cl.el.style.color = fg || "#fff";
    cl.el.textContent = cl.el.classList.contains("bad") ? "✕" : cl.el.classList.contains("ok") ? "○" : sym || "";
  }

  function applyPalette() {
    pieces.forEach((p) => {
      const { bg, fg, sym } = pal(p.i);
      p.cellEls.forEach((pc) => {
        pc.style.background = bg;
        pc.style.color = fg || "";
        pc.textContent = sym || "";
      });
    });
    CLUES.forEach(paintClue);
    document.body.classList.toggle("cb", colorblind);
    $("#cbBtn").setAttribute("aria-pressed", colorblind);
  }

  // Clue markers show whether the piece covering the dot matches its owner.
  function updateClues() {
    let ok = 0;
    CLUES.forEach((cl) => {
      const v = occ[cl.r][cl.c];
      cl.el.classList.toggle("ok", v === cl.k);
      cl.el.classList.toggle("bad", v !== -1 && v !== cl.k);
      paintClue(cl);
      if (v === cl.k) ok++;
    });
    return ok === CLUES.length;
  }

  function drawPiece(p, x, y, cs) {
    const { h, w } = dims(p.cells);
    const inset = cs >= 30 ? 2 : 1;
    p.el.style.left = x + "px";
    p.el.style.top = y + "px";
    p.el.style.width = w * cs + "px";
    p.el.style.height = h * cs + "px";
    p.cells.forEach(([r, c], k) => {
      const s = p.cellEls[k].style;
      s.left = c * cs + inset + "px";
      s.top = r * cs + inset + "px";
      s.width = s.height = cs - inset * 2 + "px";
    });
  }

  function render(p) {
    if (p.pos) {
      drawPiece(p, L.gx + p.pos.c * L.cell, L.gy + p.pos.r * L.cell, L.cell);
      p.el.classList.add("placed");
    } else {
      const { h, w } = dims(p.cells);
      const s = L.slots[p.i];
      drawPiece(p, s.x + (L.slot - w * L.tcell) / 2, s.y + (L.slot - h * L.tcell) / 2, L.tcell);
      p.el.classList.remove("placed");
    }
  }

  // ---------- board logic ----------
  const fits = (cells, r0, c0) =>
    cells.every(([r, c]) => {
      const R = r0 + r, C = c0 + c;
      return R >= 0 && R < N && C >= 0 && C < N && occ[R][C] === -1;
    });

  function setOcc(p, val) {
    if (!p.pos) return;
    p.cells.forEach(([r, c]) => (occ[p.pos.r + r][p.pos.c + c] = val));
  }

  function place(p, pos) {
    p.pos = pos;
    setOcc(p, p.i);
  }

  function lift(p) {
    setOcc(p, -1);
    p.pos = null;
  }

  function filledCount() {
    return occ.flat().filter((v) => v >= 0).length;
  }

  const absCells = (p) => p.cells.map(([r, c]) => [p.pos.r + r, p.pos.c + c]);

  const TARGET = PIECE_DEFS.map((_, k) =>
    [...Array(N * N).keys()].filter((i) => ANSWER.owner[i] === k).map((i) => [Math.floor(i / N), i % N])
  );

  function makeClue(i) {
    const el = document.createElement("div");
    el.className = "clue";
    play.appendChild(el);
    return { i, r: Math.floor(i / N), c: i % N, k: ANSWER.owner[i], el };
  }

  const BASE_CLUES = ANSWER.clues.length;
  const CLUES = ANSWER.clues.map(makeClue);

  // Remove dots bought during the last game.
  function resetClues() {
    CLUES.splice(BASE_CLUES).forEach((cl) => cl.el.remove());
  }

  function refresh() {
    updateDead();
    updateClues();
  }

  // Mark empty regions that can never be filled: size not a multiple of 4,
  // or a 4-cell gap no remaining piece can match.
  function updateDead() {
    const looseKeys = new Set();
    pieces.forEach((p) => !p.pos && orientations(p.cells).forEach((o) => looseKeys.add(cellKey(o))));
    const wasDead = new Set();
    boardCells.flat().forEach((d, i) => {
      if (d.classList.contains("dead")) wasDead.add(i);
      d.classList.remove("dead", "fresh");
    });
    const seen = Array(N * N).fill(false);
    const bad = [], deadRegions = [];
    let maxRegion = 0;
    for (let i = 0; i < N * N; i++) {
      if (seen[i] || occ[Math.floor(i / N)][i % N] !== -1) continue;
      const region = [], stack = [i];
      seen[i] = true;
      while (stack.length) {
        const j = stack.pop(), r = Math.floor(j / N), c = j % N;
        region.push([r, c]);
        for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const R = r + dr, C = c + dc, k = R * N + C;
          if (R < 0 || R >= N || C < 0 || C >= N || seen[k] || occ[R][C] !== -1) continue;
          seen[k] = true;
          stack.push(k);
        }
      }
      maxRegion = Math.max(maxRegion, region.length);
      if (region.length % 4 !== 0) bad.push(region);
      else if (region.length === 4 && !looseKeys.has(cellKey(normalize(region)))) deadRegions.push(region);
    }
    // If the main open area is "bad" only because small gaps were cut off it,
    // flag just the small gaps: they're the real mistake.
    bad.sort((a, b) => b.length - a.length);
    if (bad.length > 1 && bad[0].length === maxRegion && bad[0].length > bad[1].length) bad.shift();
    deadRegions.push(...bad);

    deadRegions.forEach((region) => {
      const isNew = region.some(([r, c]) => !wasDead.has(r * N + c));
      region.forEach(([r, c]) => boardCells[r][c].classList.add("dead", ...(isNew ? ["fresh"] : [])));
    });
  }

  const inBounds = (cells, r0, c0) =>
    cells.every(([r, c]) => r0 + r >= 0 && r0 + r < N && c0 + c >= 0 && c0 + c < N);

  const avoidsBlocked = (cells, r0, c0) =>
    cells.every(([r, c]) => !BLOCKED_KEYS.has((r0 + r) * N + c0 + c));

  function blockersAt(cells) {
    return [...new Set(cells.map(([r, c]) => occ[r][c]).filter((v) => v >= 0))].map((v) => pieces[v]);
  }

  function sendToTray(q) {
    lift(q);
    render(q);
  }

  // Reveal one more clue dot. Prefer a piece that has no dot yet and isn't already placed correctly.
  function addDot() {
    if (state === "ready") startTimer();
    if (state !== "running" || pausedAt !== null) return;
    if (currentScore() <= 0) return lose();
    const isRight = (k) => pieces[k].pos && absCells(pieces[k]).every(([r, c]) => ANSWER.owner[r * N + c] === k);
    const dotsFor = (k) => CLUES.filter((cl) => cl.k === k).length;
    const taken = new Set(CLUES.map((cl) => cl.i));
    const cands = ANSWER.order.filter((i) => !taken.has(i) && !isRight(ANSWER.owner[i]));
    if (!cands.length) return toast("No more dots needed!");
    const best = Math.min(...cands.map((i) => dotsFor(ANSWER.owner[i])));
    const cl = makeClue(cands.find((i) => dotsFor(ANSWER.owner[i]) === best));
    cl.el.classList.add("shimmer");
    setTimeout(() => cl.el.classList.remove("shimmer"), 500);
    CLUES.push(cl);
    positionClue(cl);
    hints++;
    score = currentScore();
    showScore(score, elapsedSeconds());
    toast(`➕ dot −${HINT_PENALTY} points`);
    refresh();
    if (score <= 0) return lose();
    checkWin();
  }

  function rotate(p, dir) {
    if (state !== "running") return;
    const next = rotateCells(p.cells, dir);
    if (!p.pos) {
      p.cells = next;
      rotations++;
      render(p);
      return;
    }
    const a = dims(p.cells), b = dims(next);
    const r0 = p.pos.r + Math.round((a.h - b.h) / 2);
    const c0 = p.pos.c + Math.round((a.w - b.w) / 2);
    setOcc(p, -1);
    const kicks = [[0, 0], [0, -1], [0, 1], [-1, 0], [1, 0], [-1, -1], [-1, 1], [1, -1], [1, 1], [0, -2], [0, 2], [-2, 0], [2, 0]];
    for (const [dr, dc] of kicks) {
      if (fits(next, r0 + dr, c0 + dc)) {
        p.cells = next;
        p.pos = { r: r0 + dr, c: c0 + dc };
        setOcc(p, p.i);
        rotations++;
        render(p);
        refresh();
        checkWin();
        return;
      }
    }
    setOcc(p, p.i);
    shake(p);
  }

  function shake(p) {
    p.el.classList.remove("shake");
    void p.el.offsetWidth;
    p.el.classList.add("shake");
    if (navigator.vibrate) navigator.vibrate(30);
  }

  function clearHints() {
    boardCells.flat().forEach((d) => d.classList.remove("hint"));
    pieces.forEach((q) => q.el.classList.remove("bumping"));
  }

  // ---------- input ----------
  function onPointerDown(e, p) {
    if (e.button !== undefined && e.button !== 0) return;
    if (drag) return;
    if (state === "ready") startTimer();
    if (state !== "running" || pausedAt !== null) return;
    touchedPieces.add(p.i);
    e.preventDefault();
    const rect = p.el.getBoundingClientRect();
    const cs = p.pos ? L.cell : L.tcell;
    drag = {
      piece: p,
      id: e.pointerId,
      sx: e.clientX,
      sy: e.clientY,
      fx: (e.clientX - rect.left) / cs,
      fy: (e.clientY - rect.top) / cs,
      moved: false,
      from: p.pos,
      touch: e.pointerType !== "mouse",
      target: null,
    };
    window.addEventListener("pointermove", onPointerMove, { passive: false });
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerCancel);
  }

  function onPointerMove(e) {
    if (!drag || e.pointerId !== drag.id) return;
    e.preventDefault();
    const p = drag.piece;
    if (!drag.moved) {
      if (Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < DRAG_THRESHOLD) return;
      drag.moved = true;
      flushPendingTap();
      lift(p);
      refresh();
      p.el.classList.add("dragging");
      p.el.classList.remove("placed");
      // Keep the grab point under the finger after the piece is scaled up from the tray.
      drag.fx = Math.min(drag.fx, dims(p.cells).w - 0.01);
      drag.fy = Math.min(drag.fy, dims(p.cells).h - 0.01);
    }
    const pr = play.getBoundingClientRect();
    const liftY = drag.touch ? L.cell * 0.8 : 0;
    const x = e.clientX - pr.left - drag.fx * L.cell;
    const y = e.clientY - pr.top - drag.fy * L.cell - liftY;
    drawPiece(p, x, y, L.cell);

    const r = Math.round((y - L.gy) / L.cell);
    const c = Math.round((x - L.gx) / L.cell);
    clearHints();
    drag.target = null;
    if (inBounds(p.cells, r, c) && avoidsBlocked(p.cells, r, c)) {
      const abs = p.cells.map(([dr, dc]) => [r + dr, c + dc]);
      const bump = blockersAt(abs);
      drag.target = { r, c, bump };
      abs.forEach(([R, C]) => boardCells[R][C].classList.add("hint"));
      bump.forEach((q) => q.el.classList.add("bumping"));
    }
    drag.overBoard = overBoard(e, pr);
  }

  function overBoard(e, pr) {
    const x = e.clientX - pr.left, y = e.clientY - pr.top;
    return x >= L.boardLeft && x <= L.boardLeft + L.boardOuter && y >= L.boardTop && y <= L.boardTop + L.boardOuter;
  }

  function endDrag() {
    window.removeEventListener("pointermove", onPointerMove);
    window.removeEventListener("pointerup", onPointerUp);
    window.removeEventListener("pointercancel", onPointerCancel);
    const p = drag.piece;
    p.el.classList.remove("dragging");
    clearHints();
    drag = null;
    return p;
  }

  function onPointerUp(e) {
    if (!drag || e.pointerId !== drag.id) return;
    const { moved, target, from, overBoard: over } = drag;
    const p = endDrag();
    if (!moved) {
      handleTap(p);
      return;
    }
    if (state !== "running") {
      if (from && fits(p.cells, from.r, from.c)) place(p, from);
      render(p);
      refresh();
      return;
    }
    if (target && avoidsBlocked(p.cells, target.r, target.c)) {
      target.bump.forEach(sendToTray); // swap: displaced pieces go back to the tray
      place(p, { r: target.r, c: target.c });
      moves++;
    } else if (over) {
      if (from && fits(p.cells, from.r, from.c)) place(p, from); // invalid drop: snap back
      shake(p);
    }
    render(p);
    refresh();
    checkWin();
    maybeShowRotationTip();
  }

  function onPointerCancel(e) {
    if (!drag || e.pointerId !== drag.id) return;
    const { from } = drag;
    const p = endDrag();
    if (from && fits(p.cells, from.r, from.c)) place(p, from);
    render(p);
    refresh();
    maybeShowRotationTip();
  }

  function handleTap(p) {
    const now = performance.now();
    if (tap.piece === p && now - tap.t < DOUBLE_TAP_MS) {
      clearTimeout(tap.timer);
      tap.piece = null;
      rotate(p, -1);
      maybeShowRotationTip();
      return;
    }
    flushPendingTap();
    tap.piece = p;
    tap.t = now;
    tap.timer = setTimeout(() => {
      tap.piece = null;
      rotate(p, 1);
      maybeShowRotationTip();
    }, DOUBLE_TAP_MS);
  }

  function flushPendingTap() {
    if (!tap.piece) return;
    clearTimeout(tap.timer);
    const p = tap.piece;
    tap.piece = null;
    rotate(p, 1);
  }

  // ---------- timer ----------
  function startTimer() {
    const history = loadModeHistory();
    if (history.mode !== MODE) saveModeHistory({ mode: MODE, count: 0, prompted: 0 });
    state = "running";
    helpBtn.disabled = true;
    startTime = performance.now();
    tick();
  }

  function tick() {
    if (pausedAt !== null) return;
    score = currentScore();
    showScore(score, elapsedSeconds());
    if (score <= 0) return lose();
    rafId = requestAnimationFrame(tick);
  }

  const elapsedSeconds = () => Math.max(0, ((pausedAt ?? performance.now()) - startTime) / 1000);

  function currentScore() {
    const elapsed = elapsedSeconds();
    if (elapsed >= SECONDS) return 0;
    const remaining = Math.min(1, (SECONDS - elapsed) / (SECONDS - SCORE_HOLD_SECONDS));
    const timeScore = Math.max(1, Math.floor(MAX_SCORE * remaining));
    return Math.max(0, timeScore - hints * HINT_PENALTY);
  }

  function showScore(points, elapsed) {
    timerText.textContent = String(points);
    const remaining = Math.max(0, 1 - elapsed / SECONDS);
    timerFill.style.width = `${100 * remaining}%`;
    timerFill.classList.toggle("warn", remaining <= 1 / 3 && remaining > 1 / 6);
    timerFill.classList.toggle("danger", remaining <= 1 / 6);
    timerText.classList.toggle("danger", points <= MAX_SCORE / 6);
  }

  function stopTimer() {
    cancelAnimationFrame(rafId);
    helpBtn.disabled = false;
    clearTimeout(tap.timer);
    tap.piece = null;
  }

  // ---------- end states ----------
  function checkWin() {
    if (state !== "running" || filledCount() !== PLAYABLE_CELLS) return;
    score = currentScore();
    showScore(score, elapsedSeconds());
    if (score <= 0) return lose();
    if (!updateClues()) {
      toast("Full, but some clues don't match");
      return;
    }
    stopTimer();
    state = "won";
    hintBtn.hidden = true;
    finishedNewGameBtn.hidden = false;
    const storedCompleted = loadCompleted();
    completed[puzzleKey(MODE, VERSION, PUZZLE_NO)] = true;
    if (storedCompleted) {
      Object.assign(completed, storedCompleted);
      completed[puzzleKey(MODE, VERSION, PUZZLE_NO)] = true;
      try {
        localStorage.setItem(COMPLETED_KEY, JSON.stringify(completed));
      } catch (error) {
        console.warn("Could not save completed puzzle", error);
        toast("Completed puzzle could not be saved");
      }
    } else {
      toast("Completed puzzle could not be saved");
    }
    $("#puzzleStatus").hidden = false;
    $(".puzzle-label").title = `${$("#puzzleNumber").textContent} · Completed`;
    recordResult(true, score);
    boardEl.classList.add("won");
    confetti();
    if (navigator.vibrate) navigator.vibrate([40, 40, 80]);
    setTimeout(() => showResult(true), 900);
  }

  function lose() {
    stopTimer();
    state = "over";
    hintBtn.hidden = true;
    finishedNewGameBtn.hidden = false;
    score = 0;
    showScore(score, elapsedSeconds());
    if (drag) {
      const { from } = drag;
      const p = endDrag();
      if (from && fits(p.cells, from.r, from.c)) place(p, from);
      render(p);
    }
    refresh();
    recordResult(false, score);
    if (navigator.vibrate) navigator.vibrate(200);
    setTimeout(() => showResult(false), 400);
  }

  function reset() {
    stopTimer();
    hintBtn.hidden = false;
    finishedNewGameBtn.hidden = true;
    occ = Array.from({ length: N }, () => Array(N).fill(-1));
    BLOCKED_CELLS.forEach(([r, c]) => (occ[r][c] = -2));
    pieces.forEach((p) => {
      p.pos = null;
      p.cells = normalize(p.def.cells);
      p.el.classList.remove("placed", "dragging", "shake", "bumping");
    });
    moves = 0;
    rotations = 0;
    touchedPieces.clear();
    rotationTipSeen = false;
    hints = 0;
    resetClues();
    score = MAX_SCORE;
    boardEl.classList.remove("won");
    showScore(score, 0);
    refresh();
    layout();
  }

  // ---------- stats ----------
  function loadModeHistory() {
    try {
      const raw = localStorage.getItem(MODE_HISTORY_KEY);
      if (raw === null) return { mode: MODE, count: 0, prompted: 0 };
      const history = JSON.parse(raw);
      if (!history || !["classic", "blocked"].includes(history.mode)
        || !Number.isSafeInteger(history.count) || history.count < 0
        || !Number.isSafeInteger(history.prompted) || history.prompted < 0
        || history.prompted > history.count) throw new Error("Invalid mode history");
      return history;
    } catch (error) {
      console.warn("Could not load mode history", error);
      toast("Mode reminders could not be loaded");
      return { mode: MODE, count: 0, prompted: 0 };
    }
  }

  function saveModeHistory(history) {
    try {
      localStorage.setItem(MODE_HISTORY_KEY, JSON.stringify(history));
    } catch (error) {
      console.warn("Could not save mode history", error);
      toast("Mode reminders could not be saved");
    }
  }

  function loadStats() {
    try {
      return { played: 0, wins: 0, streak: 0, maxStreak: 0, bestScore: null, scoredGames: 0, totalScore: 0, ...JSON.parse(localStorage.getItem(STATS_KEY)) };
    } catch {
      return { played: 0, wins: 0, streak: 0, maxStreak: 0, bestScore: null, scoredGames: 0, totalScore: 0 };
    }
  }

  function recordResult(won, points) {
    const history = loadModeHistory();
    if (history.mode !== MODE) {
      history.mode = MODE;
      history.count = 0;
      history.prompted = 0;
    }
    history.count++;
    saveModeHistory(history);
    const s = loadStats();
    s.played++;
    s.scoredGames++;
    s.totalScore += points;
    if (won) {
      s.wins++;
      s.streak++;
      s.maxStreak = Math.max(s.maxStreak, s.streak);
      s.bestScore = s.bestScore == null ? points : Math.max(s.bestScore, points);
    } else {
      s.streak = 0;
    }
    try { localStorage.setItem(STATS_KEY, JSON.stringify(s)); } catch {}
  }

  function statsHTML() {
    const s = loadStats();
    const pct = s.played ? Math.round((s.wins / s.played) * 100) : 0;
    return `<div class="stats">
      <div><b>${s.played}</b><span>Played</span></div>
      <div><b>${pct}</b><span>Win %</span></div>
      <div><b>${s.streak}</b><span>Streak</span></div>
      <div><b>${s.bestScore == null ? "–" : s.bestScore}</b><span>Best score</span></div>
      <div><b>${s.scoredGames ? Math.round(s.totalScore / s.scoredGames) : "–"}</b><span>Average score</span></div>
    </div>`;
  }

  // ---------- modals ----------
  function openModal(html, onBind) {
    modal.innerHTML = html;
    overlay.classList.add("show");
    onBind && onBind();
  }
  function closeModal() {
    overlay.classList.remove("show");
    if (pausedAt !== null) {
      startTime += performance.now() - pausedAt;
      pausedAt = null;
      $("#app").inert = false;
      modal.removeAttribute("role");
      modal.removeAttribute("aria-modal");
      modal.removeAttribute("aria-labelledby");
      rotationTipFocus?.focus();
      rotationTipFocus = null;
      if (state === "running") tick();
    }
  }
  function maybeShowRotationTip() {
    if (state !== "running" || pausedAt !== null || drag || tap.piece || rotations || rotationTipSeen
        || touchedPieces.size < 5 || overlay.classList.contains("show")) return;
    rotationTipSeen = true;
    try {
      if (localStorage.getItem(ROTATION_TIP_KEY) === "1") return;
    } catch (error) {
      console.warn("Could not load rotation reminder preference", error);
      toast("Rotation reminder preference could not be loaded");
    }
    pausedAt = performance.now();
    score = currentScore();
    showScore(score, elapsedSeconds());
    if (score <= 0) {
      pausedAt = null;
      return lose();
    }
    cancelAnimationFrame(rafId);
    rotationTipFocus = document.activeElement;
    $("#app").inert = true;
    modal.setAttribute("role", "dialog");
    modal.setAttribute("aria-modal", "true");
    modal.setAttribute("aria-labelledby", "rotationTipTitle");
    openModal(
      `<h2 id="rotationTipTitle">Rotate pieces</h2>
       <p>Tap ↻ or double-tap ↺ a piece to rotate it.</p>
       <p class="sub">Your game is paused.</p>
       <button class="btn" id="rotationTipOk">OK</button>
       <button class="btn ghost" id="rotationTipNever">DON'T SHOW AGAIN</button>`,
      () => {
        $("#rotationTipOk").onclick = closeModal;
        $("#rotationTipNever").onclick = () => {
          try {
            localStorage.setItem(ROTATION_TIP_KEY, "1");
          } catch (error) {
            console.warn("Could not save rotation reminder preference", error);
            closeModal();
            toast("Could not save rotation reminder preference");
            return;
          }
          closeModal();
        };
        $("#rotationTipOk").focus();
      }
    );
  }
  function changeGame(mode, number, version = VERSION, confirmed = false) {
    if (!confirmed && state === "running" && !window.confirm("Leave this game? Your progress will be lost.")) return;
    const next = new URL(location.href);
    if (mode === "blocked") next.searchParams.set("mode", "blocked");
    else next.searchParams.delete("mode");
    if (version >= 2) next.searchParams.set("v", String(version));
    else next.searchParams.delete("v");
    next.searchParams.set("p", String(number));
    location.href = next;
  }
  function switchMode() {
    changeGame(BLOCKED_MODE ? "classic" : "blocked", PUZZLE_NO);
  }
  function nextGame() {
    function goNext(mode) {
      if (state === "running" && !window.confirm("Leave this game? Your progress will be lost.")) return;
      try {
        const latest = loadCompleted();
        if (latest) Object.assign(completed, latest);
        const number = findUncompleted(mode, PUZZLE_NO + 1);
        changeGame(mode, number, CURRENT_VERSION, true);
      } catch (error) {
        console.warn("Could not find another puzzle", error);
        toast("Could not find another puzzle");
      }
    }
    const history = loadModeHistory();
    if (history.mode === MODE
      && Math.floor(history.count / 10) > Math.floor(history.prompted / 10)) {
      history.prompted = history.count;
      saveModeHistory(history);
      openModal(
        `<h2>Try a different mode?</h2>
         <p>You've completed ${history.count} games in ${BLOCKED_MODE ? "Black Squares" : "Classic"} without playing the other mode.</p>
         <button class="btn" id="tryModeBtn">TRY ${BLOCKED_MODE ? "CLASSIC" : "BLACK SQUARES"}</button>
         <button class="btn ghost" id="stayModeBtn">STAY IN ${BLOCKED_MODE ? "BLACK SQUARES" : "CLASSIC"}</button>`,
        () => {
          $("#tryModeBtn").onclick = () => goNext(BLOCKED_MODE ? "classic" : "blocked");
          $("#stayModeBtn").onclick = () => goNext(MODE);
        }
      );
      return;
    }
    goNext(MODE);
  }
  overlay.addEventListener("click", (e) => {
    if (e.target === overlay) closeModal();
  });

  const rulesHTML = `
    <ul>
      <li><b>Drag</b> ${BLOCKED_MODE ? "all 7 pieces onto the open squares" : "all 9 pieces onto the 6×6 squzzle"}.</li>
      ${BLOCKED_MODE ? "<li><span class=\"blocked-swatch\"></span> The 8 dark striped squares are blocked and cannot be covered.</li>" : ""}
      <li><b>Clues:</b> a dot <span class="clue-swatch"></span> must be covered by the piece of the same colour. There's only one answer: work it out!</li>
      <li><b>Tap</b> a piece to rotate ↻ &nbsp; <b>Double-tap</b> to rotate ↺</li>
      <li>Move placed pieces any time. Drop one on top of others to swap them back to the tray.</li>
      <li><span class="dead-swatch"></span> Light striped squares can't be filled by any piece: move something! A red ✕ means a dot is covered by the wrong piece.</li>
      <li>Stuck? <b>Add dot</b> reveals another clue (costs ${HINT_PENALTY} points). A green ○ means the matching piece covers that dot, not necessarily that the whole piece is in its final position.</li>
      <li><b>👁</b> switches to colour-blind colours and symbols.</li>
      <li>Start with <b>${MAX_SCORE} points</b>. After ${SCORE_HOLD_SECONDS} seconds, they decrease to zero at ${SECONDS / 60} minutes. Fill every ${BLOCKED_MODE ? "open " : ""}square before your score reaches zero!</li>
    </ul>
    <p class="sub">The bar starts moving when you touch your first piece or add a dot. Dots cost points immediately.</p>`;

  function showHelp() {
    openModal(`<h2>How to play</h2>${rulesHTML}<button class="btn alt" id="okBtn">GOT IT</button>`, () => {
      $("#okBtn").onclick = closeModal;
    });
  }

  function showStats() {
    openModal(`<h2>Statistics</h2>${statsHTML()}<button class="btn alt" id="okBtn">CLOSE</button>`, () => {
      $("#okBtn").onclick = closeModal;
    });
  }

  function miniBoardHTML(values = occ.flat()) {
    const cells = values.map((v) => v === -2
      ? `<i class="blocked"></i>`
      : `<i style="${v === -1 ? "" : "background:" + pal(v).bg}"></i>`);
    return `<div class="mini">${cells.join("")}</div>`;
  }

  function showAnswerComparison() {
    const answer = ANSWER.owner.map((owner, i) => BLOCKED_KEYS.has(i) ? -2 : owner);
    openModal(
      `<h2>Correct answer</h2>
       <div class="comparison">
         <div class="comparison-board"><b>Your attempt</b>${miniBoardHTML()}</div>
         <div class="comparison-board"><b>Correct answer</b>${miniBoardHTML(answer)}</div>
       </div>
       <button class="btn ghost" id="backToResultBtn">BACK TO RESULTS</button>
       <button class="btn alt" id="nextBtn">NEW GAME ▶</button>
       <button class="btn ghost" id="againBtn">PLAY AGAIN</button>
       <button class="btn ghost" id="viewBoardBtn">VIEW PUZZLE</button>`,
      () => {
        $("#backToResultBtn").onclick = () => showResult(false);
        $("#nextBtn").onclick = nextGame;
        $("#viewBoardBtn").onclick = closeModal;
        $("#againBtn").onclick = () => {
          reset();
          state = "ready";
          closeModal();
        };
      }
    );
  }

  function showResult(won) {
    const filled = filledCount();
    const head = won
      ? `<h2>Squzzled! 🎉</h2><div class="big">${score}</div><p class="sub">points</p>
         <p class="sub">${moves} moves · ${rotations} rotations · ${hints} extra dot${hints === 1 ? "" : "s"}</p>`
      : `<h2>Out of points</h2><div class="big">0 points</div>
         <p class="sub">${filled}/${PLAYABLE_CELLS} squares filled</p>${miniBoardHTML()}`;
    openModal(
      `${head}${statsHTML()}
       ${won ? "" : '<button class="btn" id="answerBtn">SHOW ANSWER</button>'}
       <button class="btn" id="shareBtn">SHARE 📤</button>
       <button class="btn alt" id="nextBtn">NEW GAME ▶</button>
       <button class="btn ghost" id="againBtn">PLAY AGAIN</button>
       <button class="btn ghost" id="viewBoardBtn">VIEW PUZZLE</button>`,
      () => {
        if (!won) $("#answerBtn").onclick = showAnswerComparison;
        $("#shareBtn").onclick = () => share(won);
        $("#nextBtn").onclick = nextGame;
        $("#viewBoardBtn").onclick = closeModal;
        $("#againBtn").onclick = () => {
          reset();
          state = "ready";
          closeModal();
        };
      }
    );
  }

  function shareText(won) {
    const url = location.href.split("#")[0];
    if (won) {
      const leftBlocks = Math.round((score / MAX_SCORE) * 10);
      const bar = "🟩".repeat(leftBlocks) + "⬜".repeat(10 - leftBlocks);
      return `Squzzler${BLOCKED_MODE ? " Black Squares" : ""} #${PUZZLE_NO} ✅ ${score} points\n${bar}\n✋${moves} 🔄${rotations} ➕${hints}\n${url}`;
    }
    const grid = occ.map((row) => row.map((v) => (v === -2 ? "⬛" : v === -1 ? "⬜" : "🟨")).join("")).join("\n");
    return `Squzzler${BLOCKED_MODE ? " Black Squares" : ""} #${PUZZLE_NO} ❌ 0 points · ${filledCount()}/${PLAYABLE_CELLS} ➕${hints}\n${grid}\n${url}`;
  }

  async function share(won) {
    const text = shareText(won);
    if (navigator.share && matchMedia("(pointer: coarse)").matches) {
      try {
        await navigator.share({ text });
        return;
      } catch (err) {
        if (err && err.name === "AbortError") return;
      }
    }
    try {
      await navigator.clipboard.writeText(text);
      toast("Copied results to clipboard");
    } catch {
      toast("Couldn't copy – sorry!");
    }
  }

  function toast(msg) {
    const t = $("#toast");
    t.textContent = msg;
    t.classList.add("show");
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => t.classList.remove("show"), 1800);
  }

  function confetti() {
    const colors = PIECE_DEFS.map((_, i) => pal(i).bg);
    for (let i = 0; i < 90; i++) {
      const d = document.createElement("div");
      d.className = "confetti";
      d.style.left = Math.random() * 100 + "vw";
      d.style.background = colors[i % colors.length];
      d.style.animationDuration = 1.4 + Math.random() * 1.6 + "s";
      d.style.animationDelay = Math.random() * 0.4 + "s";
      d.style.borderRadius = Math.random() < 0.5 ? "50%" : "2px";
      document.body.appendChild(d);
      setTimeout(() => d.remove(), 3600);
    }
  }

  // ---------- boot ----------
  const menuBtn = $("#menuBtn");
  const gameMenu = $("#gameMenu");
  $("#puzzleNumber").textContent = `Puzzle #${PUZZLE_NO}${VERSION === 1 ? " · Original" : ""}`;
  $("#puzzleStatus").hidden = !isCompleted(MODE, VERSION, PUZZLE_NO);
  $(".puzzle-label").title = $("#puzzleNumber").textContent
    + ($("#puzzleStatus").hidden ? "" : " · Completed");
  $("#prevPuzzleBtn").disabled = PUZZLE_NO <= 1;
  $("#nextPuzzleBtn").disabled = VERSION >= 2 && PUZZLE_NO >= MAX_PUZZLE_NO;
  $("#prevPuzzleBtn").onclick = () => { if (PUZZLE_NO > 1) changeGame(MODE, PUZZLE_NO - 1); };
  $("#nextPuzzleBtn").onclick = () => {
    if (VERSION === 1 || PUZZLE_NO < MAX_PUZZLE_NO) changeGame(MODE, PUZZLE_NO + 1);
  };
  function setMenuOpen(open) {
    gameMenu.hidden = !open;
    menuBtn.setAttribute("aria-expanded", String(open));
  }
  menuBtn.onclick = () => setMenuOpen(gameMenu.hidden);
  document.addEventListener("click", (e) => {
    if (!e.target.closest(".menu-wrap")) setMenuOpen(false);
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && pausedAt !== null) {
      closeModal();
      return;
    }
    if (e.key === "Escape" && !gameMenu.hidden) {
      setMenuOpen(false);
      menuBtn.focus();
    }
  });
  $("#switchModeBtn").textContent = `Switch to ${BLOCKED_MODE ? "Classic" : "Black Squares"}`;
  $("#switchModeBtn").onclick = () => { setMenuOpen(false); switchMode(); };
  $("#newGameBtn").onclick = () => { setMenuOpen(false); nextGame(); };
  finishedNewGameBtn.onclick = nextGame;
  helpBtn.onclick = () => { setMenuOpen(false); showHelp(); };
  helpIconBtn.onclick = showHelp;
  hintBtn.onclick = addDot;
  $("#statsBtn").onclick = () => { setMenuOpen(false); showStats(); };
  $("#cbBtn").onclick = () => {
    colorblind = !colorblind;
    try { localStorage.setItem(CB_KEY, colorblind ? "1" : "0"); } catch {}
    applyPalette();
    toast(colorblind ? "Colour-blind mode on" : "Colour-blind mode off");
  };
  window.addEventListener("resize", layout);
  window.visualViewport && window.visualViewport.addEventListener("resize", () => {
    if (window.visualViewport.scale === 1) layout();
  });

  applyPalette();
  reset();

  // Test hook (used by automated tests; harmless in production).
  window.__squzzler = { get state() { return state; }, pieces, get occ() { return occ; }, get layout() { return L; }, ANSWER, CLUES, TARGET, refresh, boardCells };
})();
