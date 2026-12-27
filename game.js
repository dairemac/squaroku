(() => {
  "use strict";

  const GAME_VERSION = "112";
  const IS_APP = Boolean(window.Capacitor);
  const IS_IOS_APP = window.Capacitor?.getPlatform?.() === "ios";
  // After an update, a cached older page can load newer game code; load the matching page once.
  const pageScript = document.currentScript;
  if (pageScript && new URL(pageScript.src, location.href).searchParams.get("v") !== GAME_VERSION) {
    const fresh = new URL(location.href);
    if (fresh.searchParams.get("updated") === GAME_VERSION) {
      document.body.textContent = "Squaroku has been updated. Please refresh the page.";
    } else {
      fresh.searchParams.set("updated", GAME_VERSION);
      location.replace(fresh);
    }
    return;
  }

  const PUZZLE = window.SQUAROKU_PUZZLE;
  const N = PUZZLE.size;
  const MAX_DOTS = 18; // including the puzzle's starting dots
  // "exact": any added dot leaves the level.
  const DIFFICULTIES = {
    beginner: { label: "Beginner", clues: 18 },
    easy: { label: "Easy", clues: 14 },
    medium: { label: "Medium", clues: 10 },
    hard: { label: "Hard", clues: 7 },
    expert: { label: "Expert", clues: 5, exact: true },
  };
  // A dot total belongs to the easiest level that starts with no more dots than that;
  // an exact level holds only its own count, so totals just above it count as the next level.
  function levelForDots(total) {
    const levels = Object.keys(DIFFICULTIES);
    return levels.find((level) => DIFFICULTIES[level].exact ? DIFFICULTIES[level].clues === total : DIFFICULTIES[level].clues <= total)
      ?? levels.findLast((level) => !DIFFICULTIES[level].exact);
  }
  const DIFFICULTY_KEY = "squaroku-difficulty-v1";
  const DOUBLE_TAP_MS = 280;
  const DRAG_THRESHOLD = 6;
  const REPLACE_HOLD_MS = 300;
  const CB_KEY = "squaroku-colorblind";
  const CLOCK_KEY = "squaroku-show-clock";
  const ROTATION_TIP_KEY = "squaroku-hide-rotation-tip";
  const COMPLETED_KEY = "squaroku-completed-puzzles-v1";
  // Daily puzzles use numbers above the numbered puzzles, so their results share the normal storage.
  const DAILY_OFFSET = 2000000000;
  const MAX_PUZZLE_NO = DAILY_OFFSET - 1;
  const DAILY_START_DAY = Date.UTC(2026, 11, 14) / 86400000; // Daily #1, as a local calendar day
  const ANALYTICS_CONSENT_KEY = "squaroku-analytics-consent";
  const MEASUREMENT_ID = "G-M9YTNKC6MT";
  const FEEDBACK_EMAIL = "squaroku@gmail.com";
  const CURRENT_VERSION = 3;
  const QUERY = new URLSearchParams(location.search);
  const START_PREVIEW = QUERY.get("first-run") === "1";
  const PREVIEW = START_PREVIEW || QUERY.get("first-run") === "preview";
  const BLOCKED_MODE = false;
  const RESULTS_KEY = "squaroku-dot-results-v1";
  const ATTEMPTS_KEY = "squaroku-attempts-v1";
  const DRAFTS_KEY = "squaroku-unfinished-v1";
  const MODE = BLOCKED_MODE ? "blocked" : "classic";
  const HASH_NUMBER = location.hash ? location.hash.slice(1) : null;
  const challengeCode = QUERY.get("challenge");
  const isChallenge = challengeCode !== null;
  const targetSeconds = isChallenge && QUERY.has("time") ? Number(QUERY.get("time")) : null;
  const IS_DAILY = !START_PREVIEW && /^daily-/.test(HASH_NUMBER || "");
  const REQUESTED_NUMBER = isChallenge ? String(parseInt(challengeCode, 36))
    : START_PREVIEW ? null : IS_DAILY ? HASH_NUMBER.slice(6) : HASH_NUMBER || QUERY.get("p");
  // Opening the site or app without a puzzle link shows the home screen.
  const IS_HOME = REQUESTED_NUMBER === null;
  const AUTO_PUZZLE = IS_HOME;
  const VERSION = CURRENT_VERSION;

  let localStorage;
  try {
    if (PREVIEW) {
      const previewStore = window.sessionStorage;
      const previewKey = "squaroku-first-run-preview-v1";
      if (START_PREVIEW) previewStore.removeItem(previewKey);
      localStorage = {
        getItem(key) {
          const data = JSON.parse(previewStore.getItem(previewKey) || "{}");
          return Object.prototype.hasOwnProperty.call(data, key) ? data[key] : null;
        },
        setItem(key, value) {
          const data = JSON.parse(previewStore.getItem(previewKey) || "{}");
          data[key] = String(value);
          previewStore.setItem(previewKey, JSON.stringify(data));
        },
      };
    } else {
      localStorage = window.localStorage;
    }
  } catch (error) {
    console.warn("Could not access game storage", error);
    document.body.textContent = "The game could not access browser storage. Please check your browser's storage settings and reload.";
    return;
  }

  // Keep old keys for existing tabs; copy only when the new key does not exist.
  try {
    for (const suffix of ["colorblind", "hide-rotation-tip", "mode-history-v1",
      "completed-puzzles-v1", "stats-v1", "blocked-stats-v1"]) {
      const newKey = `squaroku-${suffix}`;
      const oldValue = localStorage.getItem(`squzzler-${suffix}`);
      if (oldValue !== null && localStorage.getItem(newKey) === null) {
        localStorage.setItem(newKey, oldValue);
      }
    }
  } catch (error) {
    console.warn("Could not migrate saved game data", error);
    document.body.textContent = "Saved game data could not be migrated. Please check your browser's storage settings and reload.";
    return;
  }

  let colorblind = localStorage.getItem(CB_KEY) !== "0"; // on unless turned off
  let showClock = localStorage.getItem(CLOCK_KEY) === "1"; // off unless turned on
  // One tick everywhere: a white check centred in a green circle.
  const TICK_ICON = `<svg class="tick" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="12"/><path d="M6.6 12.3l3.6 3.6 7.2-7.4"/></svg>`;

  const $ = (s) => document.querySelector(s);
  const requestedDifficulty = QUERY.get("difficulty");
  if (isChallenge && (HASH_NUMBER || QUERY.has("p") || !requestedDifficulty || START_PREVIEW
      || !/^[1-9a-z][0-9a-z]{0,5}$/.test(challengeCode)
      || !/^(0|[1-9]\d{0,8})$/.test(QUERY.get("time") ?? "0"))) {
    document.body.textContent = "This challenge link is invalid. Ask your friend to share it again.";
    return;
  }
  const savedDifficulty = localStorage.getItem(DIFFICULTY_KEY);
  const DIFFICULTY = START_PREVIEW ? "easy"
    : requestedDifficulty || (Object.hasOwn(DIFFICULTIES, savedDifficulty) ? savedDifficulty : "easy");
  const guided = DIFFICULTY === "beginner" && !IS_HOME && !isChallenge;
  if ((QUERY.has("v") && !["1", "2", "3"].includes(QUERY.get("v")))
      || (requestedDifficulty !== null && !Object.hasOwn(DIFFICULTIES, requestedDifficulty))
      || (!AUTO_PUZZLE && (!/^[1-9]\d*$/.test(REQUESTED_NUMBER)
        || !Number.isSafeInteger(Number(REQUESTED_NUMBER))
        || Number(REQUESTED_NUMBER) > MAX_PUZZLE_NO))) {
    document.body.textContent = "This Squaroku link is invalid or uses an unsupported version.";
    return;
  }
  // One day of leeway lets a player in a later time zone open a shared daily link.
  if (IS_DAILY && Number(REQUESTED_NUMBER) > todayDailyNo() + 1) {
    document.body.textContent = "This daily Squaroku isn't available yet.";
    return;
  }
  // Game version 59 gave new puzzles to the numbers whose old puzzle needed more than 5 dots
  // (listed up to #1000), so results saved for those numbers are cleared once.
  const REPLACED_PUZZLES = new Set([6, 19, 20, 28, 48, 74, 83, 90, 96, 122, 136, 170, 212, 268, 276, 298, 382, 391,
    397, 404, 410, 425, 462, 491, 505, 516, 520, 526, 530, 563, 597, 641, 652, 660, 713, 749, 752, 803, 807, 855,
    874, 880, 947, 952, 975, 988]);
  const REPLACED_CLEANUP_KEY = "squaroku-replaced-puzzles-cleared-v1";
  function clearReplacedPuzzles() {
    const replaced = (puzzle) => typeof puzzle === "string" && puzzle.startsWith(`classic:${CURRENT_VERSION}:`)
      && REPLACED_PUZZLES.has(Number(puzzle.split(":").pop()));
    try {
      if (localStorage.getItem(REPLACED_CLEANUP_KEY)) return;
      for (const key of [COMPLETED_KEY, RESULTS_KEY]) {
        const value = JSON.parse(localStorage.getItem(key));
        if (value && typeof value === "object" && !Array.isArray(value)) {
          localStorage.setItem(key, JSON.stringify(Object.fromEntries(Object.entries(value).filter(([puzzle]) => !replaced(puzzle)))));
        }
      }
      const attempts = JSON.parse(localStorage.getItem(ATTEMPTS_KEY));
      if (Array.isArray(attempts)) {
        localStorage.setItem(ATTEMPTS_KEY, JSON.stringify(attempts.filter((entry) => !replaced(entry?.puzzle))));
      }
      localStorage.setItem(REPLACED_CLEANUP_KEY, "1");
    } catch (error) {
      console.warn("Could not clear results for replaced puzzles", error);
    }
  }
  clearReplacedPuzzles();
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
      toast("Solved Squarokus could not be loaded");
      return null;
    }
    // A puzzle is complete at any level, so completions saved per level are merged.
    const normalized = Object.fromEntries(Object.keys(value).map((key) => {
      const parts = key.split(":");
      return [parts.length === 4 && Object.hasOwn(DIFFICULTIES, parts[2]) ? `${parts[0]}:${parts[1]}:${parts[3]}` : key, true];
    }));
    if (JSON.stringify(normalized) !== JSON.stringify(value)) {
      value = normalized;
      try {
        localStorage.setItem(COMPLETED_KEY, JSON.stringify(value));
      } catch (error) {
        console.warn("Could not update completed puzzle history", error);
        toast("Solved Squaroku history could not be updated");
      }
    }
    return value;
  }
  let completed = loadCompleted() || {};
  const puzzleKey = (mode, version, number, level = DIFFICULTY) => `${mode}:${version}:${level}:${number}`;
  const completionKey = (mode, version, number) => `${mode}:${version}:${number}`;
  const isCompleted = (mode, version, number) => Object.hasOwn(completed, completionKey(mode, version, number));
  const play = $("#play");
  const playStatus = $("#playStatus");
  const boardEl = $("#board");
  const trayEl = $("#tray");
  const overlay = $("#overlay");
  const modal = $("#modal");
  const helpBtn = $("#helpBtn");
  const helpIconBtn = $("#helpIconBtn");
  const hintBtn = $("#hintBtn");
  const startOverBtn = $("#startOverBtn");
  const difficultyWrap = $("#difficultyWrap");
  const difficultySelect = $("#difficultySelect");
  const toolsEl = $("#tools");
  const finishedNextBtn = $("#finishedNextBtn");
  const finishedBar = $("#finishedBar");
  const timerWrap = $("#timerWrap");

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

  // Attempt 0 keeps each number's original seed; later attempts give it a fresh puzzle.
  const puzzleSeed = (number, attempt, salt) =>
    attempt ? (number * 9973 + salt) ^ Math.imul(attempt, 0x9e3779b9) : number * 9973 + salt;

  function variedPieces(number, blockedMode, attempt) {
    const rand = mulberry32(puzzleSeed(number, attempt, 193));
    // Alternate square-free and square-containing sets so adjacent puzzles visibly differ.
    const defs = [...new Map(PUZZLE.pieces.map((piece) => [piece.shape, piece])).values()]
      .filter((def) => number % 2 === 0 || def.shape !== "O");
    const shapes = defs.map((def) => ({ def, count: 0, orients: orientations(def.cells) }));
    const filled = Array(N * N).fill(false), placed = [];
    function fill() {
      const i = filled.indexOf(false);
      if (i < 0) return number % 2 !== 0 || placed.some((entry) => entry.shape.def.shape === "O");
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
      if (number % 2 === 0) {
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

  function makePuzzle(number, mode, attempt = 0) {
    const blockedMode = mode === "blocked";
    const { defs, blocked } = variedPieces(number, blockedMode, attempt);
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
    const rand = mulberry32(puzzleSeed(number, attempt, 17));
    const owner = owners[Math.floor(rand() * owners.length)];
    const unique = (clues) => owners.filter((o) => clues.every((i) => o[i] === owner[i])).length === 1;
    const order = shuffle([...Array(N * N).keys()].filter((i) => owner[i] !== -1), rand);
    let clues = order.slice();
    for (const i of order) {
      if (clues.length <= PUZZLE.clues) break;
      const without = clues.filter((x) => x !== i);
      if (unique(without)) clues = without;
    }
    const fewestClues = clues.length;
    const target = DIFFICULTIES[DIFFICULTY].clues;
    while (clues.length < target) {
      const counts = Array(defs.length).fill(0);
      clues.forEach((i) => counts[owner[i]]++);
      const remaining = order.filter((i) => !clues.includes(i));
      const fewest = Math.min(...remaining.map((i) => counts[owner[i]]));
      clues.push(remaining.find((i) => counts[owner[i]] === fewest));
    }
    return { defs, blocked, blockedKeys, answer: { owner, clues, order }, fewestClues };
  }

  // Every puzzle has exactly one answer from 5 dots: a number whose first puzzle needs
  // more is regenerated until it doesn't, so all levels share it.
  function puzzleAt(number) {
    for (let attempt = 0; ; attempt++) {
      const puzzle = makePuzzle(number, MODE, attempt);
      if (MODE === "blocked" || puzzle.fewestClues <= PUZZLE.clues) return puzzle;
    }
  }

  function findUncompleted(mode, start) {
    for (let number = start; number <= MAX_PUZZLE_NO; number++) {
      if (!isCompleted(mode, CURRENT_VERSION, number)) return number;
    }
    throw new Error("No more puzzle numbers are available");
  }

  const PUZZLE_NO = AUTO_PUZZLE ? findUncompleted(MODE, 1)
    : IS_DAILY ? DAILY_OFFSET + Number(REQUESTED_NUMBER) : Number(REQUESTED_NUMBER);
  const DAILY_NO = IS_DAILY ? PUZZLE_NO - DAILY_OFFSET : null;
  const PUZZLE_NAME = isChallenge ? "Challenge" : IS_DAILY ? `Daily #${DAILY_NO}` : `#${PUZZLE_NO}`;
  const { defs: PIECE_DEFS, blocked: BLOCKED_CELLS, blockedKeys: BLOCKED_KEYS, answer: ANSWER } = puzzleAt(PUZZLE_NO);
  const PLAYABLE_CELLS = N * N - BLOCKED_CELLS.length;
  const palette = shuffle(PUZZLE.palette.slice(), mulberry32(puzzleSeed(PUZZLE_NO, 0, 71)))
    .map(({ bg, sym }) => ({ bg, sym, fg: contrastColour(bg) }));
  const canonical = new URL(location.href);
  canonical.searchParams.delete("p");
  canonical.searchParams.delete("v");
  canonical.searchParams.delete("mode");
  canonical.searchParams.delete("level-change");
  canonical.searchParams.delete("updated");
  canonical.searchParams.delete("shared");
  if (IS_HOME) canonical.searchParams.delete("difficulty");
  else canonical.searchParams.set("difficulty", DIFFICULTY);
  if (PREVIEW) canonical.searchParams.set("first-run", "preview");
  canonical.hash = IS_HOME || isChallenge ? "" : puzzleHash(PUZZLE_NO);
  history.replaceState(null, "", canonical);

  // ---------- state ----------
  let occ; // occ[r][c] = piece index, -1 (empty), or -2 (blocked)
  let pieces = [];
  let state = "ready"; // ready | running | won | solved (an earlier solve shown on opening)
  let pausedAt = null;
  let rotationTipFocus = null;
  let moves = 0;
  let rotations = 0;
  const touchedPieces = new Set();
  let rotationTipSeen = false;
  let hints = 0;
  let showMeHints = 0;
  let showMeMarkers = [];
  let shownPiece = null;
  let guidedPiece = null;
  let attemptId = null;
  // Solve time counts only while the game is on screen: it stops when the page is hidden or a tip pauses play.
  let attemptLive = false; // from the first move until solved or reset; Start over keeps it going
  let activeMs = 0, clockMark = 0, clockRunning = false, clockTimer = 0;
  let clockShown = false; // the clock was on screen during this attempt, so its time may be shared
  let solveTime = null; // { seconds, newBest } for the results screen
  let bestFilled = 0;
  let attemptsWithoutProgress = 0;
  let dotReminderShown = false;
  let wrongPlaceTipShown = false;
  let L = {}; // layout metrics
  let drag = null;
  let tap = { piece: null, t: 0, timer: 0 };
  const undoStack = [];
  let placedOnce = false;
  let resumed = false;
  let draftError = false;
  let example = null;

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

  function makePiece(def, i) {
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
    return { i, def, cells: normalize(def.cells), pos: null, el, cellEls };
  }

  pieces = PIECE_DEFS.map((def, i) => {
    const p = makePiece(def, i);
    const { el } = p;
    el.addEventListener("pointerdown", (e) => onPointerDown(e, p));
    slotEls[i].addEventListener("pointerdown", (e) => {
      if (e.pointerType === "touch" && !p.pos) onPointerDown(e, p);
    });
    el.addEventListener("contextmenu", (e) => e.preventDefault());
    return p;
  });

  // ---------- layout ----------
  function layout() {
    if (IS_HOME || play.hidden) return; // the board is hidden behind Home or Statistics
    const PW = play.clientWidth;
    const PH = play.clientHeight;
    if (example && (example.width !== PW || example.height !== PH)) stopExample();
    const gap = 6;
    const trayGap = 12;
    const SIDE_GAP = 28;
    const pieceCount = pieces.length;
    // Stacked: the board above the tray (phones). Side by side: a 3×3 tray left of the board (wide screens).
    const fit = (cell, side) => {
      const tcell = Math.floor(cell * 0.48);
      const slot = 4 * tcell + 8;
      const boardOuter = N * cell + 12;
      if (side) {
        const cols = 3, rows = Math.ceil(pieceCount / cols);
        const trayW = cols * slot + (cols - 1) * gap, trayH = rows * slot + (rows - 1) * gap;
        const width = boardOuter + SIDE_GAP + trayW;
        if (width > PW) return null;
        return { side, cell, tcell, slot, boardOuter, cols, rows, gap, total: Math.max(boardOuter, trayH), width };
      }
      let cols = Math.min(5, Math.floor((PW + gap) / (slot + gap)));
      if (cols < 3 || boardOuter > PW) return null;
      const rows = Math.ceil(pieceCount / cols);
      cols = Math.ceil(pieceCount / rows);
      const total = boardOuter + trayGap + rows * slot + (rows - 1) * gap;
      return { side, cell, tcell, slot, boardOuter, cols, rows, gap, total, width: Math.max(boardOuter, cols * slot + (cols - 1) * gap) };
    };
    const best = (side, max) => {
      let found = null;
      for (let cell = max; cell >= 22; cell--) {
        found = fit(cell, side) || found;
        if (found && found.cell === cell && found.total <= PH) break;
      }
      return found;
    };
    let chosen = best(false, 76);
    // Side by side only when it gives a clearly bigger board (wide screens and phones held sideways).
    const side = PW > PH ? best(true, 96) : null;
    if (side && side.total <= PH && (!chosen || side.cell >= chosen.cell + 4 || chosen.total > PH)) chosen = side;
    // The app has no browser bars, so the same fit comes out bigger than on a phone browser; keep it a little smaller.
    if (IS_APP && chosen.cell > 22) chosen = fit(Math.max(22, Math.round(chosen.cell * 0.85)), chosen.side) || chosen;
    const { cell, tcell, slot, boardOuter, cols, rows, total, width } = chosen;
    // Side by side, the game stays just under its controls rather than floating on tall screens.
    const groupTop = Math.max(0, Math.min(chosen.side ? 24 : Infinity, Math.floor((PH - total) / 3)));
    const top = chosen.side ? groupTop + Math.floor((total - boardOuter) / 2) : groupTop;
    const trayW = cols * slot + (cols - 1) * gap;
    const trayH = rows * slot + (rows - 1) * gap;
    // Side by side, the tray is on the left so pieces are dragged left to right onto the board.
    const groupLeft = Math.round((PW - width) / 2);
    const boardLeft = chosen.side ? groupLeft + trayW + SIDE_GAP : Math.round((PW - boardOuter) / 2);
    document.documentElement.style.setProperty("--cell", cell + "px");
    boardEl.style.left = boardLeft + "px";
    boardEl.style.top = top + "px";

    const trayLeft = chosen.side ? groupLeft : Math.round((PW - trayW) / 2);
    const trayTop = chosen.side ? groupTop + Math.floor((total - trayH) / 2) : top + boardOuter + trayGap;
    trayEl.style.left = trayLeft + "px";
    trayEl.style.top = trayTop + "px";
    trayEl.style.width = trayW + "px";
    trayEl.style.height = trayH + "px";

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
    showMeMarkers.forEach(({ el, i }) => {
      el.style.left = L.gx + (i % N) * L.cell + "px";
      el.style.top = L.gy + Math.floor(i / N) * L.cell + "px";
      el.style.width = el.style.height = L.cell + "px";
    });
  }

  function positionClue(cl) {
    const m = Math.round(L.cell * 0.42);
    const s = cl.el.style;
    s.width = s.height = m + "px";
    s.fontSize = Math.round(m * 0.6) + "px";
    s.left = L.gx + cl.c * L.cell + (L.cell - m) / 2 + "px";
    s.top = L.gy + cl.r * L.cell + (L.cell - m) / 2 + "px";
  }

  // Colour-blind symbols are drawn shapes (used as CSS masks) so they look the same on every device and grow with the board.
  const SYMBOL_SHAPES = {
    circle: '<circle cx="12" cy="12" r="9.5"/>',
    square: '<rect x="3.5" y="3.5" width="17" height="17" rx="2"/>',
    triangle: '<path d="M12 2.8 22.4 20.6H1.6Z" stroke="#000" stroke-width="1.6" stroke-linejoin="round"/>',
    diamond: '<path d="M12 1.2 22.8 12 12 22.8 1.2 12Z"/>',
    star: '<path d="M12 2 14.7 9.1 22.3 9.5 16.4 14.2 18.3 21.5 12 17.4 5.7 21.5 7.6 14.2 1.7 9.5 9.3 9.1Z" stroke="#000" stroke-width="1.2" stroke-linejoin="round"/>',
    plus: '<path d="M9 2.5h6V9h6.5v6H15v6.5H9V15H2.5V9H9Z"/>',
    heart: '<path d="M12 21.5C6 17.6 1.8 13.9 1.8 8.9A5.4 5.4 0 0 1 12 6.4a5.4 5.4 0 0 1 10.2 2.5c0 5-4.2 8.7-10.2 12.6Z"/>',
    cross: '<path transform="rotate(45 12 12)" d="M9.2 1.5h5.6v7.7h7.7v5.6h-7.7v7.7H9.2v-7.7H1.5V9.2h7.7Z"/>',
    half: '<circle cx="12" cy="12" r="8.6" fill="none" stroke="#000" stroke-width="2.8"/><path d="M12 3.4a8.6 8.6 0 0 0 0 17.2Z"/>',
  };
  const SYMBOLS = Object.fromEntries(Object.entries(SYMBOL_SHAPES).map(([name, shape]) => [name,
    `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">${shape}</svg>`)}")`]));
  const symbolMask = (sym) => SYMBOLS[sym] || "none";

  // Symbols and match rings use black on light pieces, white on dark ones.
  function contrastColour(bg) {
    const rgb = bg.slice(1).match(/../g).map((hex) => {
      const channel = parseInt(hex, 16) / 255;
      return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
    });
    const luminance = 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
    return luminance > 0.179 ? "#000" : "#fff";
  }

  function paintClue(cl) {
    const { bg, fg, sym } = palette[cl.k];
    cl.el.style.background = bg;
    cl.el.style.color = fg;
    cl.el.style.setProperty("--clue-outline", fg);
    cl.el.style.setProperty("--sym", symbolMask(sym));
    cl.el.textContent = cl.el.classList.contains("bad") ? "✕" : "";
  }

  function paintPiece(p) {
    const { bg, fg, sym } = palette[p.i];
    p.cellEls.forEach((pc) => {
      pc.style.background = bg;
      pc.style.color = fg;
      pc.style.setProperty("--sym", symbolMask(sym));
    });
  }

  function updateSymbols() {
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
  const topLeft = (cells) => ({ r: Math.min(...cells.map(([r]) => r)), c: Math.min(...cells.map(([, c]) => c)) });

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

  const dragPrompt = "Drag the highlighted piece over its dots";

  function focusBeginnerPiece(piece) {
    if (!guided) return;
    if (shownPiece && shownPiece !== piece) clearShowMe();
    guidedPiece = piece;
  }

  function updateBeginnerFocus() {
    if (state !== "ready" && state !== "running") focusBeginnerPiece(null);
    else if (!guidedPiece || !misplaced(guidedPiece)) {
      focusBeginnerPiece(pieces.find(p => p.pos && misplaced(p)) || pieces.find(misplaced));
    }
    pieces.forEach(p => {
      const active = p === guidedPiece && !drag;
      slotEls[p.i].classList.toggle("guided-slot", active && !p.pos);
      p.el.classList.toggle("guided-piece", active && !!p.pos);
    });
    CLUES.forEach(cl => cl.el.classList.toggle("matching", !shownPiece && cl.k === guidedPiece?.i));
  }

  function beginnerPrompt() {
    if (!guidedPiece) return "";
    if (drag) return shownPiece ? "Cover the outlined squares" : "Cover the circled dots";
    const turn = cellKey(guidedPiece.cells) !== cellKey(normalize(TARGET[guidedPiece.i]));
    if (shownPiece) return turn ? "Tap to turn, or tap Hint to place it" : "Drag to the outline, or tap Hint to place it";
    if (attemptsWithoutProgress >= 6) return "Tap Hint to see where this piece fits";
    if (example || turn) return "Tap the highlighted piece to turn it";
    if (guidedPiece.pos && CLUES.every(cl => cl.k !== guidedPiece.i || occ[cl.r][cl.c] === cl.k)) {
      return "Right dots, wrong spot. Tap Hint";
    }
    return dragPrompt;
  }

  function refresh() {
    const hasGap = updateDead();
    updateClues();
    updateControls();
    if (guided) updateBeginnerFocus();
    playStatus.textContent = hasGap && !drag && !shownPiece && (guided || !Object.keys(completed).length) ? "That gap can't be filled."
      : guided ? beginnerPrompt()
      : !isChallenge ? "" : targetSeconds === null ? "Set a time to beat" : `Time to beat: ${clockText(targetSeconds)}`;
  }

  // Added dots can bring a game into an easier level's range; it never shows as harder than chosen.
  function currentLevel() {
    if (CLUES.length === BASE_CLUES) return DIFFICULTY; // a puzzle may need extra starting dots
    const levels = Object.keys(DIFFICULTIES);
    const byDots = levelForDots(CLUES.length);
    return levels.indexOf(byDots) < levels.indexOf(DIFFICULTY) ? byDots : DIFFICULTY;
  }

  // e.g. "Expert → Hard" when added dots moved the game into an easier level.
  function levelText(name = (level) => DIFFICULTIES[level].label) {
    const level = currentLevel();
    return name(DIFFICULTY) + (level === DIFFICULTY ? "" : ` → ${name(level)}`);
  }

  const levelName = (level) => `<span class="level-name band-${level}">${DIFFICULTIES[level].label}</span>`;

  // The level is locked from the first move until Start over, Play again or another puzzle.
  function updateControls() {
    const locked = isChallenge || state !== "ready";
    const level = locked && !isChallenge ? currentLevel() : DIFFICULTY;
    startOverBtn.disabled = state !== "running";
    $("#undoBtn").disabled = state !== "running" || !undoStack.length;
    difficultySelect.disabled = locked;
    difficultySelect.value = level;
    difficultyWrap.classList.toggle("locked", locked);
    $("#difficultyLabel").textContent = DIFFICULTIES[level].label;
  }

  // Clear the board and added dots and unlock the level; the attempt continues, so it isn't counted as a loss.
  function startOver() {
    if (state !== "running" || pausedAt !== null || drag) return;
    if ((filledCount() || hints || showMeHints || rotations) &&
        !window.confirm(isChallenge ? `Start over? This resets your pieces.${placedOnce ? " Your time will keep running." : ""}`
          : "Start over? This clears your pieces and hints. Your time will keep running.")) return;
    const attempt = attemptId, live = attemptLive, shown = clockShown;
    const hadPlacement = placedOnce;
    trackEvent("start_over", { difficulty: DIFFICULTY, added_dots: hints, filled: filledCount() });
    updateClock();
    const ms = activeMs;
    reset();
    attemptId = attempt;
    placedOnce = hadPlacement;
    attemptLive = live;
    activeMs = ms;
    clockShown = shown;
    if (isChallenge) {
      state = "running";
      updateControls();
    }
    updateClock();
    saveDraft();
  }

  const turns = PIECE_DEFS.map((def) => orientations(def.cells));

  // Show a real move with a separate piece, never through the hint or attempt paths.
  function showExample() {
    if (!guided || resumed || state !== "ready" || document.hidden || isCompleted(MODE, VERSION, PUZZLE_NO)) return;
    const key = `squaroku-example:${draftKey}`;
    try {
      const storage = PREVIEW ? localStorage : window.sessionStorage;
      if (storage.getItem(key)) return;
      storage.setItem(key, "1");
    } catch (error) {
      console.warn("Could not remember the Beginner example", error);
    }
    // Prefer a single tap. If a piece already faces the right way, a full cycle is needed.
    let piece, taps = Infinity;
    for (const p of pieces) {
      if (turns[p.i].length === 1 || !CLUES.some(cl => cl.k === p.i)) continue;
      const target = cellKey(normalize(TARGET[p.i]));
      const count = turns[p.i].findIndex(cells => cellKey(cells) === target) || turns[p.i].length;
      if (count < 0) continue;
      if (count < taps) {
        piece = p;
        taps = count;
      }
    }
    if (!piece) return;
    focusBeginnerPiece(piece);
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      refresh();
      return;
    }
    const slot = slotEls[piece.i];
    const dots = CLUES.filter(cl => cl.k === piece.i);
    example = { piece, slot, dots, width: play.clientWidth, height: play.clientHeight };
    slot.classList.add("example-slot");
    refresh();

    const copy = makePiece(piece.def, piece.i);
    example.copy = copy;
    copy.el.setAttribute("aria-hidden", "true");
    copy.el.classList.add("example-piece");
    paintPiece(copy);
    render(copy);
    piece.el.classList.add("example-source");
    slot.style.setProperty("--taps", taps);
    const turn = () => {
      copy.cells = rotateCells(copy.cells, 1);
      render(copy);
      taps--;
      example.timer = setTimeout(taps ? turn : slide, 800);
    };
    const slide = () => {
      playStatus.textContent = dragPrompt;
      copy.el.classList.add("sliding");
      copy.pos = topLeft(TARGET[piece.i]);
      render(copy);
      example.timer = setTimeout(land, 850);
    };
    const land = () => {
      dots.forEach(cl => {
        cl.el.classList.remove("matching");
        cl.el.classList.add("example-match");
      });
      example.timer = setTimeout(() => {
        copy.el.classList.add("fading");
        example.timer = setTimeout(stopExample, 350);
      }, 850);
    };
    example.timer = setTimeout(turn, 600);
  }

  function stopExample() {
    if (!example) return;
    clearTimeout(example.timer);
    example.copy.el.remove();
    example.slot.classList.remove("example-slot");
    example.piece.el.classList.remove("example-source");
    example.dots.forEach(cl => cl.el.classList.remove("example-match"));
    example = null;
    refresh();
  }

  // Drafts store complete arrangements. Only position changes enter the undo history.
  function arrangement() {
    return pieces.map((p) => {
      const turn = turns[p.i].findIndex((cells) => cellKey(cells) === cellKey(p.cells));
      return p.pos ? [turn, p.pos.r, p.pos.c] : [turn];
    });
  }

  function restoreArrangement(board) {
    const used = new Set(BLOCKED_KEYS);
    if (!Array.isArray(board) || board.length !== pieces.length) throw new Error("Invalid board size");
    const restored = board.map((entry, i) => {
      if (!Array.isArray(entry) || ![1, 3].includes(entry.length) || !entry.every(Number.isInteger)) {
        throw new Error("Invalid piece");
      }
      const [turn, r, c] = entry;
      const cells = turns[i][turn];
      if (!cells) throw new Error("Invalid rotation");
      if (entry.length === 1) return { cells, pos: null };
      if (!inBounds(cells, r, c)) throw new Error("Piece outside board");
      for (const [y, x] of cells) {
        const square = (r + y) * N + c + x;
        if (used.has(square)) throw new Error("Overlapping pieces");
        used.add(square);
      }
      return { cells, pos: { r, c } };
    });
    pieces.forEach(lift);
    pieces.forEach((p, i) => {
      p.cells = restored[i].cells;
      place(p, restored[i].pos);
      p.el.classList.remove("hint-placed");
    });
  }

  function finishMove(before, placed = false) {
    if (before) {
      const moved = pieces.map((p, i) => p.pos?.r !== before[i][1] || p.pos?.c !== before[i][2]);
      if (moved.some(Boolean)) {
        undoStack.push({ before, moved });
        if (undoStack.length > 50) undoStack.shift();
      }
    }
    if (placed && !placedOnce) {
      placedOnce = true;
      trackEvent("first_piece_placed", { difficulty: DIFFICULTY, duration_s: attemptSeconds() });
    }
    refresh();
    checkWin();
    if (state === "running") saveDraft();
  }

  function undoMove() {
    if (state !== "running" || drag || pausedAt !== null) return;
    flushPendingTap();
    if (state !== "running" || !undoStack.length) return;
    clearShowMe();
    const { before, moved } = undoStack.pop();
    const current = pieces.map(({ cells, pos }) => ({ cells, pos }));
    restoreArrangement(before);
    // Keep later rotations (including their edge adjustments) wherever they still fit.
    pieces.forEach((p, i) => {
      const { cells, pos } = current[i];
      const target = moved[i] ? p.pos : pos;
      setOcc(p, -1);
      if (!target || fits(cells, target.r, target.c)) {
        p.cells = cells;
        p.pos = target;
      }
      setOcc(p, p.i);
    });
    if (guided) focusBeginnerPiece(pieces.find(p => moved[p.i] && misplaced(p)));
    refresh();
    layout();
    checkWin();
    if (state === "running") saveDraft();
  }

  // Local only: the account syncs results, not partially played boards.
  const draftKey = puzzleKey(MODE, VERSION, PUZZLE_NO);
  function readDrafts() {
    const data = JSON.parse(localStorage.getItem(DRAFTS_KEY) || "{}");
    if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("Invalid saved games");
    return data;
  }

  function draftWarning(error) {
    console.warn("Could not access unfinished game", error);
    if (!draftError) toast("Couldn't save or load progress on this device.");
    draftError = true;
  }

  function saveDraft() {
    if (!attemptLive || !attemptId || IS_HOME || isChallenge) return false;
    try {
      const latest = loadCompleted();
      if (!latest || latest[completionKey(MODE, VERSION, PUZZLE_NO)]) return false;
      const drafts = readDrafts();
      updateClock();
      drafts[draftKey] = {
        id: attemptId, updated: Date.now(), running: state === "running",
        board: drag?.before || arrangement(), extra: CLUES.slice(BASE_CLUES).map((cl) => cl.i),
        showMeHints, outlined: shownPiece?.i ?? null, guidedPiece: guidedPiece?.i,
        activeMs, clockShown, placedOnce, moves, rotations,
      };
      localStorage.setItem(DRAFTS_KEY, JSON.stringify(drafts));
      draftError = false;
      return true;
    } catch (error) {
      draftWarning(error);
      return false;
    }
  }

  function clearSolvedDrafts() {
    try {
      const drafts = readDrafts();
      for (const level of Object.keys(DIFFICULTIES)) delete drafts[puzzleKey(MODE, VERSION, PUZZLE_NO, level)];
      localStorage.setItem(DRAFTS_KEY, JSON.stringify(drafts));
    } catch (error) {
      draftWarning(error);
    }
  }

  function restoreDraft() {
    try {
      const saved = readDrafts()[draftKey];
      if (!saved) return;
      const history = loadAttempts();
      if (!history?.some((a) => a.id === saved.id && a.puzzle === draftKey && a.dots === null)) return;
      const { extra, outlined } = saved;
      if (!Number.isFinite(saved.activeMs) || saved.activeMs < 0 ||
          ![saved.moves, saved.rotations, saved.showMeHints].every((n) => Number.isSafeInteger(n) && n >= 0) ||
          ![saved.running, saved.clockShown, saved.placedOnce].every((v) => typeof v === "boolean") ||
          !Array.isArray(extra) || BASE_CLUES + extra.length > MAX_DOTS ||
          new Set([...ANSWER.clues, ...extra]).size !== BASE_CLUES + extra.length ||
          extra.some((i) => !Number.isInteger(i) || !(ANSWER.owner[i] >= 0)) ||
          (saved.guidedPiece !== undefined && (!guided || !Number.isInteger(saved.guidedPiece) || !pieces[saved.guidedPiece])) ||
          (outlined !== null && (DIFFICULTY !== "beginner" || !Number.isInteger(outlined) || !pieces[outlined]))) {
        throw new Error("Invalid saved attempt");
      }
      restoreArrangement(saved.board);
      extra.forEach((i) => CLUES.push(makeClue(i)));
      hints = extra.length;
      showMeHints = saved.showMeHints;
      moves = saved.moves;
      rotations = saved.rotations;
      placedOnce = saved.placedOnce;
      activeMs = saved.activeMs;
      clockShown = saved.clockShown;
      attemptId = saved.id;
      attemptLive = true;
      state = saved.running ? "running" : "ready";
      bestFilled = filledCount();
      resumed = true;
      if (guided) guidedPiece = pieces[outlined ?? saved.guidedPiece] || null;
      if (outlined !== null) outlinePiece(pieces[outlined]);
      updateDotButton();
      refresh();
      layout();
      updateClock();
    } catch (error) {
      draftWarning(error);
    }
  }

  function canLeave() {
    if (isChallenge && attemptLive) return window.confirm("Leave this challenge? Your time and board won't be saved.");
    return !attemptLive || saveDraft() || window.confirm("Leave this game? Your current board won't be saved.");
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
    return deadRegions.length > 0;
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

  function updateDotButton() {
    if (isChallenge) {
      hintBtn.disabled = true;
      hintBtn.title = "Hints are disabled in challenges";
      hintBtn.setAttribute("aria-label", hintBtn.title);
      return;
    }
    if (DIFFICULTY === "beginner") {
      hintBtn.disabled = false;
      hintBtn.classList.remove("has-count");
      $("#dotCount").textContent = "";
      $("#dotAnnouncement").textContent = "";
      hintBtn.setAttribute("aria-label", "Get a hint: shows where a piece goes");
      hintBtn.title = "Get a hint: shows where a piece goes";
      return;
    }
    const full = CLUES.length >= MAX_DOTS;
    const count = `${hints} added dot${hints === 1 ? "" : "s"}`;
    hintBtn.disabled = full;
    hintBtn.classList.toggle("has-count", hints > 0);
    $("#dotCount").textContent = hints ? String(hints) : "";
    $("#dotAnnouncement").textContent = `${count}${full ? "; maximum dots reached" : ""}`;
    hintBtn.setAttribute("aria-label", `${full ? "Maximum dots reached" : "Get a hint: adds a clue dot"}; ${count}`);
    hintBtn.title = full ? "Maximum dots reached" : "Get a hint: adds a clue dot";
  }

  function clearShowMe() {
    showMeMarkers.forEach(({ el }) => el.remove());
    showMeMarkers = [];
    if (shownPiece) shownPiece.el.classList.remove("show-me-piece");
    shownPiece = null;
  }

  const misplaced = (p) => !p.pos || absCells(p).some(([r, c]) => ANSWER.owner[r * N + c] !== p.i);

  // Beginner: a second Hint on the outlined piece puts it in its answer squares.
  function placeForYou(piece) {
    const before = arrangement();
    clearShowMe();
    const cells = TARGET[piece.i];
    const keys = new Set(cells.map(([r, c]) => r * N + c));
    lift(piece);
    pieces.filter((q) => q !== piece && q.pos && absCells(q).some(([r, c]) => keys.has(r * N + c))).forEach(sendToTray);
    piece.cells = normalize(cells);
    place(piece, topLeft(cells));
    moves++;
    showMeHints++;
    trackEvent("piece_placed_for_you", { show_me_hints: showMeHints });
    piece.el.classList.add("hint-placed");
    setTimeout(() => piece.el.classList.remove("hint-placed"), 2000);
    render(piece);
    layout();
    finishMove(before);
  }

  function showMe() {
    if (pausedAt !== null || drag || state === "won" || state === "solved") return;
    flushPendingTap();
    if (state === "ready") startGame();
    if (!guidedPiece) return;
    if (shownPiece) return placeForYou(shownPiece);
    outlinePiece(guidedPiece);
    attemptsWithoutProgress = 0;
    showMeHints++;
    trackEvent("show_me_used", { show_me_hints: showMeHints });
    refresh();
    layout();
    saveDraft();
  }

  function outlinePiece(piece) {
    clearShowMe();
    shownPiece = piece;
    piece.el.classList.add("show-me-piece");
    TARGET[piece.i].forEach(([r, c]) => {
      const el = document.createElement("div");
      el.className = "show-me-cell";
      play.appendChild(el);
      showMeMarkers.push({ el, i: r * N + c });
    });
  }

  // Reveal one more clue dot. Prefer a piece that has no dot yet and isn't already placed correctly.
  function addDot() {
    if (state === "ready") startGame();
    if (state !== "running" || pausedAt !== null || CLUES.length >= MAX_DOTS) return;
    const isRight = (k) => pieces[k].pos && absCells(pieces[k]).every(([r, c]) => ANSWER.owner[r * N + c] === k);
    const dotsFor = (k) => CLUES.filter((cl) => cl.k === k).length;
    const taken = new Set(CLUES.map((cl) => cl.i));
    const cands = ANSWER.order.filter((i) => !taken.has(i) && !isRight(ANSWER.owner[i]));
    if (!cands.length) return toast("No more dots needed!");
    const best = Math.min(...cands.map((i) => dotsFor(ANSWER.owner[i])));
    const cl = makeClue(cands.find((i) => dotsFor(ANSWER.owner[i]) === best));
    cl.el.classList.add("shimmer");
    setTimeout(() => cl.el.classList.remove("shimmer"), 2000);
    const levelBefore = currentLevel();
    CLUES.push(cl);
    positionClue(cl);
    hints++;
    const level = currentLevel();
    trackEvent("dot_added", { difficulty: DIFFICULTY, added_dots: hints, level });
    toast(level === levelBefore ? "Extra dot added" : `Extra dot added · now ${DIFFICULTIES[level].label}`);
    updateDotButton();
    refresh();
    checkWin();
    if (state === "running") saveDraft();
  }

  function rotate(p, dir) {
    if (state !== "running") return;
    focusBeginnerPiece(p);
    const next = rotateCells(p.cells, dir);
    if (!p.pos) {
      p.cells = next;
      rotations++;
      render(p);
      finishMove();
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
        finishMove();
        return;
      }
    }
    setOcc(p, p.i);
    shake(p);
    if (guided) refresh();
  }

  function shake(p) {
    p.el.classList.remove("shake");
    void p.el.offsetWidth;
    p.el.classList.add("shake");
    if (navigator.vibrate) navigator.vibrate(30);
  }

  function clearDropTarget() {
    const target = drag.target;
    if (!target) return;
    clearTimeout(target.hold);
    target.cells.forEach(([r, c]) => boardCells[r][c].classList.remove("hint"));
    target.bump.forEach((q) => q.el.classList.remove("bumping"));
    if (drag.touch && target.bump.length) playStatus.textContent = guided ? beginnerPrompt() : "";
    drag.target = null;
  }

  // ---------- input ----------
  function onPointerDown(e, p) {
    if (e.button !== undefined && e.button !== 0) return;
    if (drag) return;
    if (state === "ready") startGame();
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
    updateDrag(e);
  }

  function updateDrag(e) {
    const p = drag.piece;
    if (!drag.moved) {
      if (Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < DRAG_THRESHOLD) return;
      drag.moved = true;
      flushPendingTap();
      drag.before = arrangement();
      drag.from = p.pos;
      lift(p);
      focusBeginnerPiece(p);
      refresh();
      if (!guided) CLUES.forEach((cl) => cl.el.classList.toggle("matching", cl.k === p.i));
      p.el.classList.add("dragging");
      p.el.classList.remove("placed");
      // A finger can start in the tray padding. Anchor it inside the scaled-up piece.
      const { w, h } = dims(p.cells);
      const grip = (offset, size) => drag.touch
        ? Math.max(0.5, Math.min(offset, size - 0.5)) : Math.min(offset, size - 0.01);
      drag.fx = grip(drag.fx, w);
      drag.fy = grip(drag.fy, h);
    }
    const pr = play.getBoundingClientRect();
    // Keep the piece visible without shifting a centred drop into the row above.
    const liftY = drag.touch ? L.cell / 3 : 0;
    const x = e.clientX - pr.left - drag.fx * L.cell;
    const y = e.clientY - pr.top - drag.fy * L.cell - liftY;
    drawPiece(p, x, y, L.cell);
    drag.overBoard = overBoard(e, pr);

    const r = Math.round((y - L.gy) / L.cell);
    const c = Math.round((x - L.gx) / L.cell);
    if (drag.target?.r === r && drag.target.c === c) return;
    clearDropTarget();
    if (!inBounds(p.cells, r, c) || !avoidsBlocked(p.cells, r, c)) return;
    const cells = p.cells.map(([dr, dc]) => [r + dr, c + dc]);
    const bump = blockersAt(cells);
    const target = { r, c, cells, bump };
    drag.target = target;
    cells.forEach(([R, C]) => boardCells[R][C].classList.add("hint"));
    const fade = () => bump.forEach((q) => q.el.classList.add("bumping"));
    if (drag.touch && bump.length) {
      playStatus.textContent = "Hold to replace";
      target.hold = setTimeout(() => {
        if (drag?.target !== target) return;
        target.hold = null;
        fade();
        playStatus.textContent = "Release to replace";
      }, REPLACE_HOLD_MS);
    } else fade();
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
    CLUES.forEach((cl) => cl.el.classList.remove("matching"));
    clearDropTarget();
    drag = null;
    return p;
  }

  function onPointerUp(e) {
    if (!drag || e.pointerId !== drag.id) return;
    // A quick swipe can end beyond the last pointermove delivered by the browser.
    if (drag.touch) updateDrag(e);
    if (drag.target?.hold) {
      onPointerCancel(e);
      playStatus.textContent = "Hold to replace a piece.";
      return;
    }
    const { moved, target, from, overBoard: over, before } = drag;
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
    const filled = filledCount();
    if (filled > bestFilled) {
      bestFilled = filled;
      attemptsWithoutProgress = 0;
    } else {
      attemptsWithoutProgress++;
    }
    finishMove(before, Boolean(target));
    maybeShowRotationTip();
    if (state !== "running" || maybeShowWrongPlaceTip()) return;
    if (!guided && !isChallenge && hints === 0 && !dotReminderShown && attemptsWithoutProgress >= 6 && !overlay.classList.contains("show")) {
      dotReminderShown = true;
      trackEvent("tip_shown", { tip: "stuck" });
      toast("Stuck? Tap Hint for an extra dot.");
    }
  }

  // New players often trust a matched dot. Once per game, when they seem stuck and a piece
  // sits on its own dot in the wrong place, explain that a matched dot isn't enough.
  function maybeShowWrongPlaceTip() {
    if (guided || wrongPlaceTipShown || state !== "running" || pausedAt !== null || drag
        || overlay.classList.contains("show") || Object.keys(completed).length >= 5) return false;
    const stuck = attemptsWithoutProgress >= 3 || boardCells.flat().some((d) => d.classList.contains("dead"));
    const misplaced = pieces.some((p) => p.pos && CLUES.some((cl) => cl.k === p.i && occ[cl.r][cl.c] === p.i)
      && absCells(p).some(([r, c]) => ANSWER.owner[r * N + c] !== p.i));
    if (!stuck || !misplaced) return false;
    wrongPlaceTipShown = true;
    trackEvent("tip_shown", { tip: "wrong_place" });
    attemptsWithoutProgress = 0; // give the tip a chance before suggesting an added dot
    toast("A piece can cover its dot and still be in the wrong place. Try moving it.", 5000);
    return true;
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
      maybeShowWrongPlaceTip();
      return;
    }
    flushPendingTap();
    tap.piece = p;
    tap.t = now;
    tap.timer = setTimeout(() => {
      tap.piece = null;
      rotate(p, 1);
      maybeShowRotationTip();
      maybeShowWrongPlaceTip();
    }, DOUBLE_TAP_MS);
  }

  function flushPendingTap() {
    if (!tap.piece) return;
    clearTimeout(tap.timer);
    const p = tap.piece;
    tap.piece = null;
    rotate(p, 1);
  }

  // Every event says which kind of puzzle and app it came from; puzzle numbers help find hard puzzles.
  // Opened from a Home Screen icon (iPhone or Android) or as an installed app on a computer, not in a browser tab.
  const STANDALONE = !IS_APP && (navigator.standalone === true
    || (typeof matchMedia === "function" && matchMedia("(display-mode: standalone)").matches));
  const PLATFORM = IS_IOS_APP ? "ios-app" : IS_APP ? "android-app" : STANDALONE ? "home-screen" : "web";
  // Keep account identifiers out of gameplay analytics.
  const SIGNED_IN_KEY = "squaroku-signed-in";
  let signedIn = (() => { try { return localStorage.getItem(SIGNED_IN_KEY) === "1"; } catch (error) { return false; } })();
  let sentIdentity = null;
  function setAccount(uid) {
    signedIn = Boolean(uid);
    try { localStorage.setItem(SIGNED_IN_KEY, signedIn ? "1" : "0"); } catch (error) {}
  }
  function trackEvent(name, parameters = {}) {
    if (PREVIEW || window[`ga-disable-${MEASUREMENT_ID}`] || typeof window.gtag !== "function") return;
    try {
      if (signedIn !== sentIdentity) {
        window.gtag("set", { user_properties: { signed_in: signedIn ? "yes" : "no" } });
        sentIdentity = signedIn;
      }
      const context = IS_HOME ? { platform: PLATFORM } : {
        puzzle_type: isChallenge ? "challenge" : IS_DAILY ? "daily" : "numbered", puzzle_no: IS_DAILY ? DAILY_NO : PUZZLE_NO, platform: PLATFORM,
      };
      window.gtag("event", name, { ...context, signed_in: signedIn ? "yes" : "no", ...parameters });
    } catch (error) {
      console.warn("Could not send analytics event", error);
    }
  }

  function trackEntry() {
    if (IS_HOME) {
      trackEvent("home_opened", { returning: (loadAttempts() || []).length > 0 });
      return;
    }
    const content = QUERY.get("shared");
    if (content === "puzzle" || content === "result") trackEvent("shared_link_opened", { content });
    if (state === "ready" || state === "running") {
      trackEvent("board_viewed", { difficulty: DIFFICULTY });
      if (resumed) trackEvent("puzzle_resumed", { difficulty: DIFFICULTY });
    }
  }

  function startGame() {
    stopExample();
    state = "running";
    updateControls();
    attemptLive = true;
    updateClock();
    if (isChallenge) {
      updatePuzzleStatus();
      trackEvent("challenge_started", { difficulty: DIFFICULTY, invited: targetSeconds !== null });
      return;
    }
    if (attemptId) return; // after Start over
    trackEvent("puzzle_started", { difficulty: DIFFICULTY, replay: solvedBefore() });
    const history = loadAttempts();
    if (!history) return;
    const storedCompleted = loadCompleted();
    const key = puzzleKey(MODE, VERSION, PUZZLE_NO);
    if (storedCompleted) {
      const identity = (puzzle) => {
        const parts = puzzle.split(":");
        return `${parts[0]}:${parts[1]}:${parts[parts.length - 1]}`;
      };
      const previousPuzzles = new Set([...history.map((entry) => identity(entry.puzzle)), ...Object.keys(storedCompleted).map(identity)]);
      if (previousPuzzles.size === 1 && !previousPuzzles.has(identity(key))) {
        trackEvent("second_puzzle_started");
      }
    }
    attemptId = Array.from(crypto.getRandomValues(new Uint32Array(4)), (n) => n.toString(16)).join("-");
    history.push({ id: attemptId, puzzle: key, dots: null, startDots: BASE_CLUES });
    if (!saveAttempts(history)) attemptId = null;
  }

  // "yes" when this puzzle was already solved on this device, so first tries and first solves can be counted apart from replays.
  function solvedBefore() {
    try {
      return JSON.parse(localStorage.getItem(COMPLETED_KEY) || "{}")?.[completionKey(MODE, VERSION, PUZZLE_NO)] ? "yes" : "no";
    } catch (error) {
      return "no";
    }
  }

  function attemptSeconds() {
    updateClock();
    return Math.floor(activeMs / 1000);
  }

  const clockText = (seconds) => {
    const h = Math.floor(seconds / 3600), m = Math.floor(seconds / 60) % 60, sec = String(seconds % 60).padStart(2, "0");
    return h ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
  };

  // Banks time since the last call, decides whether the clock runs now, and redraws the optional clock.
  function updateClock() {
    const now = performance.now();
    if (clockRunning) activeMs += now - clockMark;
    clockMark = now;
    clockRunning = attemptLive && (!isChallenge || placedOnce) && pausedAt === null && !document.hidden;
    const clockEl = $("#clock");
    clockEl.hidden = (!showClock && !isChallenge) || state === "won" || state === "solved";
    clockEl.textContent = clockText(Math.floor(activeMs / 1000));
    if (!clockEl.hidden && attemptLive) clockShown = true;
    clearTimeout(clockTimer);
    if (!clockEl.hidden && clockRunning) clockTimer = setTimeout(updateClock, 1000 - (activeMs % 1000) + 5);
  }

  function stopGame() {
    clearTimeout(tap.timer);
    tap.piece = null;
  }

  // ---------- end states ----------
  function checkWin() {
    if (state !== "running" || filledCount() !== PLAYABLE_CELLS) return;
    if (!updateClues()) {
      if (!guided) toast("Full, but some clues don't match");
      return;
    }
    stopGame();
    const firstSolve = solvedBefore() === "no";
    state = "won";
    attemptLive = false;
    updateClock();
    trackEvent("puzzle_completed", { added_dots: hints, difficulty: DIFFICULTY, show_me_hints: showMeHints,
      level: currentLevel(), duration_s: attemptSeconds(), replay: solvedBefore() });
    toolsEl.hidden = true;
    timerWrap.classList.add("finished");
    helpIconBtn.classList.remove("attention");
    if (isChallenge) {
      solveTime = { seconds: attemptSeconds(), newBest: false };
    } else {
      saveCompletion(firstSolve);
    }
    updatePuzzleStatus();
    boardEl.classList.add("won");
    confetti();
    if (navigator.vibrate) navigator.vibrate([40, 40, 80]);
    setTimeout(showResult, 900);
  }

  function saveCompletion(firstSolve) {
    const storedCompleted = loadCompleted();
    if (storedCompleted) {
      completed = storedCompleted;
      completed[completionKey(MODE, VERSION, PUZZLE_NO)] = true;
      try {
        localStorage.setItem(COMPLETED_KEY, JSON.stringify(completed));
        clearSolvedDrafts();
        notifySaved();
      } catch (error) {
        console.warn("Could not save completed puzzle", error);
        toast("Solved Squaroku could not be saved");
      }
    } else {
      completed[completionKey(MODE, VERSION, PUZZLE_NO)] = true;
      toast("Solved Squaroku could not be saved");
    }
    recordResult(firstSolve);
  }

  // A Squaroku solved before (at any level) opens showing its answer until Play again.
  function showSolved() {
    pieces.forEach((p) => {
      const cells = TARGET[p.i];
      p.cells = normalize(cells);
      place(p, topLeft(cells));
    });
    state = "solved";
    updateClock();
    toolsEl.hidden = true;
    timerWrap.classList.add("finished");
    finishedBar.hidden = false;
    boardEl.classList.add("solved");
    refresh();
    layout();
  }

  function reset() {
    stopExample();
    stopGame();
    undoStack.length = 0;
    placedOnce = false;
    state = "ready";
    attemptId = null;
    attemptLive = false;
    clockRunning = false;
    activeMs = 0;
    clockShown = false;
    solveTime = null;
    updateClock();
    toolsEl.hidden = false;
    timerWrap.classList.remove("finished");
    finishedBar.hidden = true;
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
    showMeHints = 0;
    clearShowMe();
    guidedPiece = null;
    bestFilled = 0;
    attemptsWithoutProgress = 0;
    dotReminderShown = false;
    wrongPlaceTipShown = false;
    resetClues();
    updateDotButton();
    boardEl.classList.remove("won", "solved");
    refresh();
    layout();
  }

  // Each puzzle contributes once, using its best result across replays.
  function loadResults() {
    try {
      const results = JSON.parse(localStorage.getItem(RESULTS_KEY) || "{}");
      if (!results || Array.isArray(results) || typeof results !== "object"
          || Object.values(results).some((n) => !Number.isSafeInteger(n) || n < 0 || n > MAX_DOTS)) {
        throw new Error("Invalid dot results");
      }
      return results;
    } catch (error) {
      console.warn("Could not load dot results", error);
      toast("Dot results could not be loaded");
      return null;
    }
  }

  const attemptLevel = (entry) => entry.puzzle.split(":")[2];
  // Best and average times use each Squaroku's first solve only, and not Beginner solves helped by Hint.
  const countedTimes = (history, level) => history
    .filter((entry) => entry.countsForTime && Number.isSafeInteger(entry.seconds) && entry.dots !== null
      && entry.puzzle.startsWith(`${MODE}:${VERSION}:`) && attemptLevel(entry) === level)
    .map((entry) => entry.seconds);

  function recordResult(firstSolve) {
    const seconds = attemptSeconds();
    const countsForTime = firstSolve && showMeHints === 0;
    solveTime = { seconds, newBest: false };
    const history = loadAttempts();
    if (history) {
      const attempt = history.find((entry) => entry.id === attemptId);
      if (attempt) {
        if (attempt.dots !== null) return; // Another tab already finished this same attempt.
        const previous = countedTimes(history.filter((entry) => entry !== attempt), DIFFICULTY);
        solveTime.newBest = countsForTime && previous.length > 0 && seconds < Math.min(...previous);
        attempt.dots = hints;
        if (DIFFICULTY === "beginner") attempt.showMeHints = showMeHints;
        attempt.completedDay = localDay();
        attempt.seconds = seconds;
        if (countsForTime) attempt.countsForTime = true;
        if (clockShown) attempt.clockShown = true;
        saveAttempts(history);
      } else {
        toast("This attempt could not be recorded");
      }
    }
    const results = loadResults();
    if (!results) return;
    const key = puzzleKey(MODE, VERSION, PUZZLE_NO);
    results[key] = key in results ? Math.min(results[key], hints) : hints;
    try {
      localStorage.setItem(RESULTS_KEY, JSON.stringify(results));
      notifySaved();
    } catch (error) {
      console.warn("Could not save dot result", error);
      toast("Dot result could not be saved");
    }
  }

  function loadAttempts() {
    try {
      const raw = localStorage.getItem(ATTEMPTS_KEY);
      if (raw === null) {
        const results = loadResults();
        if (!results) return null;
        return Object.entries(results).map(([puzzle, dots]) => ({
          id: `imported:${puzzle}`, puzzle, dots,
        }));
      }
      const history = JSON.parse(raw);
      if (!Array.isArray(history) || history.some((entry) =>
        !entry || typeof entry.id !== "string" || typeof entry.puzzle !== "string"
          || (entry.dots !== null && (!Number.isSafeInteger(entry.dots) || entry.dots < 0 || entry.dots > MAX_DOTS))
          || (entry.startDots !== undefined && (!Number.isSafeInteger(entry.startDots) || entry.startDots < 0 || entry.startDots > MAX_DOTS))
          || (entry.showMeHints !== undefined && (!Number.isSafeInteger(entry.showMeHints) || entry.showMeHints < 0))
          || (entry.seconds !== undefined && (!Number.isSafeInteger(entry.seconds) || entry.seconds < 0))
          || (entry.completedDay !== undefined && !Number.isSafeInteger(entry.completedDay)))
          || new Set(history.map((entry) => entry.id)).size !== history.length) {
        throw new Error("Invalid attempt history");
      }
      return history;
    } catch (error) {
      console.warn("Could not load attempt history", error);
      toast("Attempt history could not be loaded");
      return null;
    }
  }

  function saveAttempts(history) {
    try {
      localStorage.setItem(ATTEMPTS_KEY, JSON.stringify(history));
      notifySaved();
      return true;
    } catch (error) {
      console.warn("Could not save attempt history", error);
      toast("Attempt history could not be saved");
      return false;
    }
  }

  function resultLabel(dots) {
    if (!dots && DIFFICULTY !== "expert") return "Perfect fit";
    if (dots <= 4) return ["Dotless Expert", "Squaroku Pro", "Sharp Thinker", "Clever Solver", "Nicely Done"][dots];
    if (dots <= 6) return "Looking Good";
    if (dots <= 9) return "Keep It Rolling";
    if (dots <= 12) return "Way to Go";
    return "Good Job";
  }

  function localDay() {
    const now = new Date();
    return Math.floor(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 86400000);
  }

  // Everyone gets the same daily puzzle on the same local calendar date.
  function todayDailyNo() {
    return Math.max(1, localDay() - DAILY_START_DAY + 1);
  }
  function puzzleHash(number) {
    return number > MAX_PUZZLE_NO ? `daily-${number - DAILY_OFFSET}` : String(number);
  }
  // A daily counts toward the streak only when it is solved on its own day.
  function dailyStreaks(history) {
    const days = new Set();
    history.forEach((entry) => {
      const daily = Number(entry.puzzle.split(":").pop()) - DAILY_OFFSET;
      if (entry.dots !== null && entry.puzzle.startsWith(`${MODE}:${VERSION}:`) && daily >= 1
          && entry.completedDay === DAILY_START_DAY + daily - 1) days.add(entry.completedDay);
    });
    const today = localDay();
    const sorted = [...days].filter((day) => day <= today).sort((a, b) => a - b);
    let run = 0, max = 0;
    sorted.forEach((day, i) => {
      run = i && day === sorted[i - 1] + 1 ? run + 1 : 1;
      max = Math.max(max, run);
    });
    return { streak: sorted.length && sorted[sorted.length - 1] >= today - 1 ? run : 0, max };
  }

  // Attempts saved before starting dots were recorded use their level's count at that time;
  // before levels, puzzles started with the fewest.
  const LEGACY_START_DOTS = { beginner: 18, easy: 14, medium: 7, hard: 5 };
  function startingDots(entry) {
    if (entry.startDots !== undefined) return entry.startDots;
    const level = entry.puzzle.split(":")[2];
    return Object.hasOwn(LEGACY_START_DOTS, level) ? LEGACY_START_DOTS[level] : PUZZLE.clues;
  }

  function statsSummary(history) {
    const attempts = history.filter((entry) => entry.puzzle.startsWith(`${MODE}:${VERSION}:`));
    const { streak, max } = dailyStreaks(attempts);
    return { played: attempts.length, wins: attempts.filter((entry) => entry.dots !== null).length, streak, maxStreak: max };
  }

  // Best and average solve time per level; shown once a level has a counted solve.
  function timesHTML(history) {
    const rows = Object.keys(DIFFICULTIES).map((level) => {
      const times = countedTimes(history, level);
      if (!times.length) return "";
      const average = Math.round(times.reduce((sum, t) => sum + t, 0) / times.length);
      return `<div class="times-row" role="row"><span role="cell">${DIFFICULTIES[level].label}</span>
        <b role="cell">${clockText(Math.min(...times))}</b><span role="cell">${clockText(average)}</span><span role="cell">${times.length}</span></div>`;
    }).join("");
    if (!rows) return "";
    return `<section class="stats-card times-card">
        <h3>Solve times</h3>
        <p class="chart-sub">First solve of each Squaroku. Beginner solves using Hint don't count.</p>
        <div class="times-table" role="table" aria-label="Solve times per level">
          <div class="times-row times-head" role="row"><span role="columnheader">Level</span><span role="columnheader">Best</span>
            <span role="columnheader">Average</span><span role="columnheader">Solves</span></div>
          ${rows}
        </div>
      </section>`;
  }

  function statsHTML() {
    const history = loadAttempts();
    if (!history) return `<p class="stats-note">Statistics are unavailable.</p>`;
    const attempts = history.filter((entry) => entry.puzzle.startsWith(`${MODE}:${VERSION}:`));
    const counts = Array(MAX_DOTS + 1).fill(0);
    attempts.forEach((entry) => {
      if (entry.dots !== null) counts[Math.min(MAX_DOTS, startingDots(entry) + entry.dots)]++;
    });
    const wins = attempts.filter((entry) => entry.dots !== null).length;
    const progress = progressCounts();
    const peak = Math.max(1, ...counts);
    const fewest = Math.min(...Object.values(DIFFICULTIES).map((level) => level.clues));
    const firstSolved = counts.findIndex((count) => count > 0);
    const current = state === "won" ? Math.min(MAX_DOTS, BASE_CLUES + hints) : null;
    const bands = [];
    for (let n = firstSolved < 0 ? fewest : Math.min(fewest, firstSolved); n <= MAX_DOTS; n++) {
      const level = levelForDots(n), count = counts[n];
      if (bands.at(-1)?.level !== level) bands.push({ level, rows: [] });
      bands.at(-1).rows.push(`<div class="distribution-row${n === current ? " current" : ""}" role="listitem"
        aria-label="${n} total dots, ${DIFFICULTIES[level].label}: ${count} solve${count === 1 ? "" : "s"}">
        <span class="dot-axis">${n}</span>
        <div class="bar-track">${count ? `<div class="bar" style="width:${count / peak * 100}%"><span>${count}</span></div>` : ""}</div>
      </div>`);
    }
    const chart = bands.map(({ level, rows }) => `<div class="dot-band band-${level}">
        <div class="band-rows">${rows.join("")}</div>
        <span class="band-name" aria-hidden="true">${DIFFICULTIES[level].label}</span>
      </div>`).join("");
    return `${statsPanelHTML("daily", null, progress)}
      ${statsPanelHTML("next", null, progress)}
      ${timesHTML(history)}
      <section class="stats-card chart-card">
        <h3>Total dots per solve</h3>
        <p class="chart-sub">Starting dots plus hints. Fewer dots is harder.</p>
        ${wins ? "" : `<p class="chart-empty">Solve a Squaroku to start your chart.</p>`}
        <div class="distribution" role="list" aria-label="Solves by total dots, coloured by level">${chart}</div>
      </section>`;
  }

  // ---------- modals ----------
  function openModal(html, onBind) {
    stopExample();
    overlay.classList.remove("results-screen", "guide-screen");
    modal.innerHTML = html;
    overlay.classList.add("show");
    onBind && onBind();
  }
  function closeModal() {
    overlay.classList.remove("show");
    if (state === "won") finishedBar.hidden = false;
    overlay.classList.remove("results-screen", "guide-screen");
    statsView = statsReturn ? "stats" : null;
    if (resultsOpen) {
      resultsOpen = false;
      $("#app").inert = false;
      modal.removeAttribute("role");
      modal.removeAttribute("aria-modal");
      modal.removeAttribute("aria-label");
      modal.removeAttribute("tabindex");
      $("#menuBtn").focus();
    }
    if (guideOpen) {
      guideOpen = false;
      clearTimeout(guideScrollTimer);
      $("#app").inert = false;
      modal.removeAttribute("role");
      modal.removeAttribute("aria-modal");
      modal.removeAttribute("aria-labelledby");
      guideFocus?.focus();
      guideFocus = null;
    }
    if (pausedAt !== null) {
      pausedAt = null;
      updateClock();
      $("#app").inert = false;
      modal.removeAttribute("role");
      modal.removeAttribute("aria-modal");
      modal.removeAttribute("aria-labelledby");
      rotationTipFocus?.focus();
      rotationTipFocus = null;
    }
  }
  function maybeShowRotationTip() {
    if (guided || isChallenge || state !== "running" || pausedAt !== null || drag || tap.piece || rotations || rotationTipSeen
        || touchedPieces.size < 5 || overlay.classList.contains("show")) return;
    rotationTipSeen = true;
    try {
      if (localStorage.getItem(ROTATION_TIP_KEY) === "1") return;
    } catch (error) {
      console.warn("Could not load rotation reminder preference", error);
      toast("Rotation reminder preference could not be loaded");
    }
    pausedAt = performance.now();
    updateClock();
    trackEvent("tip_shown", { tip: "rotation" });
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
            notifySaved();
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
  function changeGame(mode, number, confirmed = false, difficulty = DIFFICULTY) {
    if (!confirmed && !canLeave()) return;
    if (difficulty !== DIFFICULTY) {
      try {
        localStorage.setItem(DIFFICULTY_KEY, difficulty);
      } catch (error) {
        console.warn("Could not save difficulty preference", error);
        toast("Difficulty preference could not be saved");
        return;
      }
    }
    const next = new URL(location.href);
    next.searchParams.delete("mode");
    next.searchParams.delete("v");
    next.searchParams.delete("p");
    next.searchParams.set("difficulty", difficulty);
    if (!IS_HOME && number === PUZZLE_NO && difficulty !== DIFFICULTY && isCompleted(MODE, VERSION, number)) {
      next.searchParams.set("level-change", "replay");
    }
    next.hash = puzzleHash(number);
    location.href = next;
  }
  function nextGame(difficulty = DIFFICULTY) {
    if (!canLeave()) return;
    try {
      const latest = loadCompleted();
      if (latest) completed = latest;
      const number = findUncompleted(MODE, IS_DAILY ? 1 : PUZZLE_NO + 1);
      changeGame(MODE, number, true, difficulty);
    } catch (error) {
      console.warn("Could not find another puzzle", error);
      toast("Could not find another Squaroku");
    }
  }
  overlay.addEventListener("click", (e) => {
    if (e.target === overlay) closeModal();
  });

  let resultsOpen = false;
  let statsView = null;

  // ---------- picture guide ----------
  // Each step is a small 4×4 scene animated by CSS ("Picture guide" in style.css). Pieces and
  // dots are placed on a 32px grid; the board's top-left cell starts at (56, 18).
  const GUIDE_SEEN_KEY = "squaroku-guide-seen-v1";
  const GUIDE_STEPS = isChallenge ? 5 : 6;
  const GUIDE_SHAPES = {
    o: [[0, 0], [0, 1], [1, 0], [1, 1]],
    i: [[0, 0], [0, 1], [0, 2], [0, 3]],
    t: [[0, 0], [0, 1], [0, 2], [1, 1]],
    lFlat: [[0, 2], [1, 0], [1, 1], [1, 2]],
    lHook: [[0, 0], [0, 1], [1, 1], [2, 1]],
    lFoot: [[0, 0], [1, 0], [1, 1], [1, 2]],
    jFlat: [[0, 0], [0, 1], [0, 2], [1, 2]],
  };
  const guidePiece = (cls, shape, k) => {
    const { bg, fg, sym } = palette[k];
    return `<div class="gp ${cls}" style='--pc:${bg};--pf:${fg};--sym:${symbolMask(sym)}'>${GUIDE_SHAPES[shape]
      .map(([r, c]) => `<b style="left:${c * 32 + 2}px;top:${r * 32 + 2}px"></b>`).join("")}</div>`;
  };
  const guideDot = (cls, k, r, c) => {
    const { bg, fg, sym } = palette[k];
    return `<div class="gd ${cls}" style='left:${65 + c * 32}px;top:${27 + r * 32}px;`
      + `--dc:${bg};--df:${fg};--do:${fg};--sym:${symbolMask(sym)}'><span class="gd-sym"></span>`
      + `<span class="gd-x">✕</span></div>`;
  };
  const guideBoard = (cls = "", marks = {}) => `<div class="gb ${cls}">${Array.from({ length: 16 },
    (_, i) => `<i${marks[i] ? ` class="${marks[i]}"` : ""}></i>`).join("")}</div>`;
  const guideTouch = (cls) => `<div class="gt ${cls}"></div>`;
  const guideCheck = (cls) => `<div class="g-check ${cls}">${TICK_ICON}</div>`;

  function guideSlides() {
    const stuck = DIFFICULTY === "beginner" ? {
      title: "Stuck? Tap Hint",
      text: "Hint shows where the highlighted piece fits. Tap Hint again to place it.",
      label: "Hint outlines the squares for the highlighted piece. Tapping Hint again places it.",
      scene: guideBoard() + guidePiece("g6-i", "i", 0) + guideDot("", 1, 2, 1) + guidePiece("g6-y", "o", 1)
        + [[2, 0], [2, 1], [3, 0], [3, 1]].map(([r, c]) =>
          `<div class="g6-sq" style="left:${56 + c * 32}px;top:${18 + r * 32}px"></div>`).join("")
        + `<div class="g-btn g6-btn g6-show">💡 Hint</div>` + guideTouch("g6-t g6-show-t"),
    } : {
      title: "Stuck? Tap Hint",
      text: "You get an extra clue. Easier levels start with more dots.",
      label: "A hint adds a new dot to the board.",
      scene: guideBoard() + guidePiece("g6-i", "i", 0) + guideDot("", 1, 2, 1) + guideDot("g6-new", 7, 1, 3)
        + `<div class="g-btn g6-btn">💡 Hint<span class="g6-count">1</span></div>`
        + guideTouch("g6-t"),
    };
    return [{
      title: "Drag pieces onto the board",
      text: IS_PHONE ? "Drag a piece onto its dots. To replace a piece, hold over it until it fades."
        : "Drag a piece onto the dots of the same colour.",
      label: "A piece is dragged into an empty space on the board.",
      scene: guideBoard("", { 5: "g1-hl", 6: "g1-hl", 9: "g1-hl", 10: "g1-hl" })
        + guidePiece("g1-o", "o", 2) + guideTouch("g1-t"),
    }, {
      title: "Fill the whole board",
      text: "Fit every piece in, with no gaps. Every Squaroku has <b>exactly one answer</b>.",
      label: "Four pieces are placed until the board is full.",
      scene: guideBoard("g2-b") + guidePiece("g2-i", "i", 0) + guidePiece("g2-o", "o", 1)
        + guidePiece("g2-l", "lFlat", 3) + guidePiece("g2-j", "lHook", 7) + guideCheck("g2-c"),
    }, {
      title: "Match the dots",
      text: "Cover each dot with the piece of the same colour. ✕ means wrong colour.",
      label: "Pieces cover dots of their own colour. A piece on a dot of another colour shows a cross.",
      scene: guideBoard() + guidePiece("g3-i", "i", 0) + guidePiece("g3-p", "lFlat", 3)
        + guidePiece("g3-o", "o", 1) + guideDot("g3-d1", 0, 0, 1) + guideDot("g3-d2", 1, 2, 1),
    }, {
      title: "Tap to turn",
      text: "Tap a piece to turn it before or after placing it. Double-tap turns it back.",
      label: "A piece turns a quarter turn with each tap before it goes on the board.",
      scene: `<div class="g-slot"></div>${guidePiece("g4-t", "t", 4)}${guideTouch("g4-r")}<div class="g4-arrow">↻</div>`,
    }, {
      title: "Right dot, wrong place?",
      text: "A piece can cover its dot and still be wrong. There's only one answer, so if others won't fit, move it.",
      label: "A piece covers its dot but leaves gaps, so the last piece cannot fit. Sliding it over makes room.",
      scene: guideBoard("g5-b", { 0: "g5-gap", 3: "g5-gap", 4: "g5-gap", 7: "g5-gap" })
        + guidePiece("g5-teal", "lFoot", 7) + guidePiece("g5-navy", "jFlat", 8) + guidePiece("g5-y", "o", 1)
        + guidePiece("g5-o", "o", 2) + guideDot("g5-d is-ok", 1, 0, 1) + guideTouch("g5-t") + guideCheck("g5-c"),
    }, stuck];
  }

  let guideOpen = false;
  let guideStep = 0;
  let guideFinished = false;
  let guideFocus = null;
  let guideScrollTimer = 0;
  function showGuide() {
    const slides = guideSlides().slice(0, GUIDE_STEPS);
    guideOpen = true;
    guideFinished = false;
    guideFocus = document.activeElement;
    $("#app").inert = true;
    modal.setAttribute("role", "dialog");
    modal.setAttribute("aria-modal", "true");
    modal.setAttribute("aria-labelledby", "guideTitle");
    openModal(`<div class="guide-head"><h2 id="guideTitle">How to play</h2>
        <button class="guide-close" id="guideClose" aria-label="Close guide">×</button></div>
      <div class="guide-track" id="guideTrack">${slides.map((slide, k) => `
        <section class="guide-slide" id="guideSlide${k}" aria-roledescription="slide" aria-label="${k + 1} of ${GUIDE_STEPS}">
          <div class="guide-stage" role="img" aria-label="${slide.label}"><div class="g-scene g${k + 1}">${slide.scene}</div></div>
          <h3>${slide.title}</h3>
          <p>${slide.text}</p>
        </section>`).join("")}</div>
      <div class="guide-dots">${slides.map((_, k) => `<button id="guideDot${k}" aria-label="Step ${k + 1}"></button>`).join("")}</div>
      <div class="guide-nav"><button class="btn ghost" id="guideBack">BACK</button><button class="btn alt" id="guideNext">NEXT</button></div>`,
    () => {
      const track = $("#guideTrack");
      // Keep the step in sync when the player swipes between pictures.
      track.addEventListener("scroll", () => {
        clearTimeout(guideScrollTimer);
        guideScrollTimer = setTimeout(() => {
          if (!guideOpen || !track.clientWidth) return;
          const step = Math.round(track.scrollLeft / track.clientWidth);
          if (step !== guideStep) setGuideStep(step, false);
        }, 80);
      });
      for (let k = 0; k < GUIDE_STEPS; k++) $(`#guideDot${k}`).onclick = () => setGuideStep(k, true);
      $("#guideBack").onclick = () => setGuideStep(guideStep - 1, true);
      $("#guideNext").onclick = () => guideStep === GUIDE_STEPS - 1 ? closeModal() : setGuideStep(guideStep + 1, true);
      $("#guideClose").onclick = closeModal;
      setGuideStep(0, false);
      $("#guideNext").focus();
    });
    overlay.classList.add("guide-screen");
    helpIconBtn.classList.remove("attention");
    try {
      localStorage.setItem(GUIDE_SEEN_KEY, "1");
      notifySaved();
    } catch (error) {
      console.warn("Could not save that the picture guide was seen", error);
    }
    trackEvent("guide_opened", { difficulty: DIFFICULTY });
  }

  function setGuideStep(step, scroll) {
    guideStep = Math.max(0, Math.min(GUIDE_STEPS - 1, step));
    for (let k = 0; k < GUIDE_STEPS; k++) {
      const current = k === guideStep;
      $(`#guideSlide${k}`).classList.toggle("active", current);
      $(`#guideSlide${k}`).setAttribute("aria-hidden", String(!current));
      if (current) $(`#guideDot${k}`).setAttribute("aria-current", "step");
      else $(`#guideDot${k}`).removeAttribute("aria-current");
    }
    const back = $("#guideBack");
    const next = $("#guideNext");
    if (guideStep === 0 && document.activeElement === back) next.focus();
    back.disabled = guideStep === 0;
    back.classList.toggle("is-hidden", guideStep === 0);
    next.textContent = guideStep === GUIDE_STEPS - 1 ? "LET'S PLAY" : "NEXT";
    if (guideStep === GUIDE_STEPS - 1 && !guideFinished) {
      guideFinished = true;
      trackEvent("guide_finished", { difficulty: DIFFICULTY });
    }
    const track = $("#guideTrack");
    if (scroll && track.scrollTo) {
      const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
      track.scrollTo({ left: guideStep * track.clientWidth, behavior: still ? "auto" : "smooth" });
    }
  }

  // Statistics is a page under the header, like Home; whatever it covers comes back on Back.
  let statsReturn = null;
  const STATS_COVERS = ["#home", "#timerWrap", "#play"];
  function showStats(back) {
    if (overlay.classList.contains("show")) {
      closeModal();
      modal.innerHTML = "";
    }
    if (!statsReturn) statsReturn = { hidden: STATS_COVERS.map((selector) => $(selector).hidden) };
    statsReturn.back = back || null;
    STATS_COVERS.forEach((selector) => { $(selector).hidden = true; });
    const page = $("#statsPage");
    page.innerHTML = `<div class="page-head">
        <button class="back-btn" id="statsBackBtn"><svg class="bi" viewBox="0 0 24 24" aria-hidden="true"><path d="M19 12H5M11 6l-6 6 6 6"/></svg>Back</button>
        <h2 id="statsTitle" tabindex="-1">Statistics</h2>
      </div>
      <div id="statisticsContent" class="stats-body">${statsHTML()}</div>`;
    page.hidden = false;
    page.scrollTop = 0;
    statsView = "stats";
    $("#statsBackBtn").onclick = () => closeStats(true);
    $("#statsTitle").focus();
  }
  function closeStats(goBack = false) {
    if (!statsReturn) return;
    const { hidden, back } = statsReturn;
    statsReturn = null;
    statsView = null;
    const page = $("#statsPage");
    page.hidden = true;
    page.innerHTML = "";
    STATS_COVERS.forEach((selector, i) => { $(selector).hidden = hidden[i]; });
    layout();
    if (goBack && back) back();
    else if (goBack) $("#menuBtn").focus();
  }

  function showFullScreen(label) {
    resultsOpen = true;
    overlay.classList.add("results-screen");
    $("#app").inert = true;
    modal.setAttribute("role", "dialog");
    modal.setAttribute("aria-modal", "true");
    modal.setAttribute("aria-label", label);
    modal.setAttribute("tabindex", "-1");
    modal.scrollTop = 0;
    modal.focus();
  }

  // The solve screen, styled like Home: a greeting, the puzzle just solved, and its matching statistics.
  function resultHTML() {
    const counts = progressCounts();
    const beginner = DIFFICULTY === "beginner";
    const used = beginner ? showMeHints : hints;
    const today = IS_DAILY && DAILY_NO === todayDailyNo();
    return `<h2 class="result-title">${greeting("Well done")}</h2>
      ${beginner ? "" : `<p class="result-rating">⭐ ${resultLabel(hints)}</p>`}
      ${solveTime ? `<p class="result-time"><span aria-hidden="true">⏱</span> ${clockText(solveTime.seconds)}${solveTime.newBest ? ` <span class="new-best">New best time!</span>` : ""}</p>` : ""}
      <div class="home-tile result-tile ${IS_DAILY ? "daily" : "next"}">${IS_DAILY ? CALENDAR_ICON : PIECES_ICON}
        <span><span class="tile-title">${today ? "Today's Squaroku" : IS_DAILY ? PUZZLE_NAME : `Squaroku ${PUZZLE_NAME}`}</span>
        <span class="tile-sub">${levelText()} · ${used ? `${used} hint${used === 1 ? "" : "s"}` : "no hints"}${today ? " · new one tomorrow" : ""}</span></span>
        ${SOLVED_PILL}
      </div>
      ${statsPanelHTML(IS_DAILY ? "daily" : "next", "resultStatsBtn", counts)}`;
  }
  function renderResult(html = true) {
    if (html) $("#statisticsContent").innerHTML = resultHTML();
    $("#resultStatsBtn").onclick = () => { trackEvent("stats_opened"); showStats(showResult); };
  }

  function showResult() {
    closeStats();
    if (isChallenge) return showChallengeResult();
    openModal(
      `<div class="result-head"><button class="guide-close" id="viewBoardBtn" aria-label="View board">×</button></div>
       <div id="statisticsContent" class="result-body">${resultHTML()}</div>
       <div class="result-actions"><button class="btn" id="shareBtn">SHARE 📤</button>
       ${guided ? `<button class="btn alt" id="nextBtn">Next Beginner</button>
       <button class="btn" id="tryEasyBtn">Try Easy</button>` :
       `<button class="btn alt" id="nextBtn">NEXT SQUAROKU<svg class="bi" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg></button>`}
       <button class="btn ghost" id="againBtn"><svg class="bi" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5v5h5"/><path d="M4.6 10A8 8 0 1 1 6 16.5"/></svg>PLAY AGAIN</button>
       <button class="btn ghost" id="resultHomeBtn">HOME</button></div>`,
      () => {
        renderResult(false);
        $("#shareBtn").onclick = share;
        $("#nextBtn").onclick = () => nextGame();
        if (guided) $("#tryEasyBtn").onclick = () => nextGame("easy");
        $("#viewBoardBtn").onclick = closeModal;
        $("#resultHomeBtn").onclick = goHome;
        $("#againBtn").onclick = () => {
          trackEvent("play_again", { from: "result" });
          reset();
          closeModal();
        };
      }
    );
    statsView = "result";
    showFullScreen("Results");
  }

  const challengeRules = "No hints. The clock starts when you place your first piece.";
  function chooseChallenge() {
    openModal(`<div class="challenge-card">
      <div class="guide-head"><h2>Challenge a friend</h2>
        <button class="guide-close" id="challengeClose" aria-label="Close challenge">×</button></div>
      <p>Race the clock on a random Squaroku. Share your time and see if a friend can beat it.</p>
      <label for="challengeLevel">Difficulty</label>
      <select id="challengeLevel">${Object.entries(DIFFICULTIES).map(([level, { label, clues }]) =>
        `<option value="${level}">${label} · ${clues} starting dots</option>`).join("")}</select>
      <button class="btn" id="challengeStart">Start challenge</button>
      <p class="sub">${challengeRules}</p>
    </div>`, () => {
      $("#challengeClose").onclick = closeModal;
      const level = $("#challengeLevel");
      level.value = DIFFICULTY;
      $("#challengeStart").onclick = () => {
        const url = new URL(location.href);
        url.searchParams.set("difficulty", level.value);
        // The same short code gives both players the same board, regardless of solve history.
        url.searchParams.set("challenge", (1 + Math.floor(Math.random() * MAX_PUZZLE_NO)).toString(36));
        url.searchParams.delete("time");
        url.searchParams.delete("hints");
        location.href = url.href;
      };
    });
    showFullScreen("Challenge a friend");
  }

  const challengeLevel = DIFFICULTIES[DIFFICULTY].label;
  function showInvitation() {
    $("#home").innerHTML = `<div class="challenge-card">
      <h2>You've been challenged!</h2>
      <p>Squaroku · ${challengeLevel}</p>
      <div class="race-time">${clockText(targetSeconds)}</div>
      <p>Your friend's time. Can you beat it?</p>
      <p>${challengeRules}</p>
      <button class="btn" id="challengeStart">Start challenge</button>
      <button class="btn ghost" id="invitationHome">Home</button>
    </div>`;
    $("#invitationHome").onclick = goHome;
    $("#challengeStart").onclick = () => {
      $("#home").hidden = true;
      timerWrap.hidden = false;
      play.hidden = false;
      layout();
      startGame();
    };
  }

  function showChallengeResult() {
    const seconds = solveTime.seconds;
    const myTime = clockText(seconds);
    const friendTime = targetSeconds === null ? null : clockText(targetSeconds);
    const difference = targetSeconds === null ? 0 : seconds - targetSeconds;
    const title = targetSeconds === null ? "Time to challenge a friend!"
      : difference === 0 ? "It's a tie!" : difference < 0 ? "You won!" : "Your friend won!";
    const comparison = targetSeconds === null ? "Send the same puzzle to a friend and see if they can beat your time."
      : `Friend: ${friendTime}`;
    openModal(`<div class="result-head"><button class="guide-close" id="viewBoardBtn" aria-label="View board">×</button></div>
      <div class="challenge-card">
        <h2 class="result-title">${title}</h2>
        <p>Squaroku · ${challengeLevel}</p>
        <div class="race-time">${myTime}</div>
        <p>Your time</p>
        <p>${comparison}</p>
        <button class="btn" id="shareBtn">${targetSeconds === null ? "Challenge a friend" : "Share back"}</button>
        <button class="btn ghost" id="nextBtn">New challenge</button>
        <button class="btn ghost" id="resultHomeBtn">Home</button>
      </div>`, () => {
      $("#viewBoardBtn").onclick = closeModal;
      $("#resultHomeBtn").onclick = goHome;
      $("#nextBtn").onclick = chooseChallenge;
      $("#shareBtn").onclick = () => {
        const url = pageUrl();
        url.searchParams.set("difficulty", DIFFICULTY);
        url.searchParams.set("challenge", challengeCode);
        url.searchParams.set("time", seconds);
        let message = `I challenge you to beat ${myTime} in Squaroku!`;
        if (targetSeconds !== null) {
          const result = difference === 0 ? `We tied at ${myTime}!`
            : difference < 0 ? `I beat your ${friendTime} with ${myTime}!`
            : `You beat my ${myTime} with ${friendTime}!`;
          message = `${result} Squaroku rematch?`;
        }
        trackEvent("share", { content: targetSeconds === null ? "challenge" : "challenge_reply" });
        return shareMessage(`${message}\n${url.href}`, "Challenge copied. Paste it into a chat.");
      };
    });
    showFullScreen("Challenge results");
  }

  // Strip query and fragment without relying on location.origin (can be null for capacitor:).
  function pageUrl() {
    return new URL(location.pathname || "/", location.href);
  }

  function shareUrl(content) {
    const url = pageUrl();
    url.searchParams.set("difficulty", DIFFICULTY);
    url.searchParams.set("shared", content);
    url.hash = puzzleHash(PUZZLE_NO);
    return url.href;
  }

  // The time is shared only when the player had the clock on screen.
  function timePart() {
    return clockShown && solveTime ? ` · ⏱ ${clockText(solveTime.seconds)}` : "";
  }

  const countText = (n, word) => n ? `${n} ${word}${n === 1 ? "" : "s"}` : `no ${word}s`;

  function shareText() {
    const level = DIFFICULTY === "beginner" ? "Beginner" : levelText();
    const detail = DIFFICULTY === "beginner"
      ? `💡 ${countText(showMeHints, "hint")}`
      : `⭐ ${resultLabel(hints)} · ${countText(hints, "added dot")}`;
    const invite = (DIFFICULTY === "beginner" ? showMeHints : hints) ? "Can you beat that?" : "Can you solve it too?";
    return `✅ I solved Squaroku ${PUZZLE_NAME} (${level})\n${detail}${timePart()}${streakLine()}\n${invite} 👉 ${shareUrl("result")}`;
  }

  function streakLine() {
    if (!IS_DAILY) return "";
    const history = loadAttempts();
    const { streak } = history ? dailyStreaks(history) : { streak: 0 };
    return streak > 1 ? `\n🔥 ${streak}-day streak` : "";
  }

  async function share() {
    trackEvent("share", { content: "result" });
    await shareMessage(shareText(), "Copied results to clipboard");
  }

  async function shareMessage(text, successMessage) {
    if (navigator.share && (IS_IOS_APP || matchMedia("(pointer: coarse)").matches)) {
      try {
        await navigator.share({ text });
        trackEvent("share_handoff", { method: "native" });
        return;
      } catch (err) {
        if (err && err.name === "AbortError") return;
      }
    }
    try {
      await navigator.clipboard.writeText(text);
      trackEvent("share_handoff", { method: "clipboard" });
      toast(successMessage);
    } catch {
      toast("Couldn't copy – sorry!");
    }
  }

  // Lets the optional sign-in (cloud.js) copy new progress to the player's account.
  function notifySaved() {
    if (!PREVIEW && typeof window.dispatchEvent === "function" && typeof Event === "function") {
      window.dispatchEvent(new Event("squaroku:saved"));
    }
  }

  function toast(msg, ms = 1800) {
    const t = $("#toast");
    t.textContent = msg;
    t.classList.add("show");
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => t.classList.remove("show"), ms);
  }

  function confetti() {
    for (let i = 0; i < 90; i++) {
      const d = document.createElement("div");
      d.className = "confetti";
      d.style.left = Math.random() * 100 + "vw";
      d.style.background = palette[i % palette.length].bg;
      d.style.animationDuration = 1.4 + Math.random() * 1.6 + "s";
      d.style.animationDelay = Math.random() * 0.4 + "s";
      d.style.borderRadius = Math.random() < 0.5 ? "50%" : "2px";
      document.body.appendChild(d);
      setTimeout(() => d.remove(), 3600);
    }
  }

  // Feedback opens the player's email app with the puzzle details filled in; there is no server.
  // ---------- Add to Home Screen ----------
  // Chrome and Edge (Android and computers) have their own install prompt; iPhone and other browsers get steps.
  const CAN_INSTALL = !IS_APP && !STANDALONE;
  const IS_PHONE = typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;
  let installPrompt = null;
  function installDevice() {
    const agent = navigator.userAgent || "";
    if (/iPhone|iPad|iPod/.test(agent) || (/Macintosh/.test(agent) && navigator.maxTouchPoints > 1)) return "ios";
    return /Android/.test(agent) ? "android" : "computer";
  }
  const INSTALL_STEPS = {
    ios: `<li>Tap <b>Share</b> (the square with an up arrow) in Safari. If you can't see it, tap <b>⋯</b> first.</li>
      <li>Tap <b>Add to Home Screen</b> (scroll down if needed).</li>
      <li>Tap <b>Add</b>.</li>`,
    android: `<li>Tap the browser menu <b>⋮</b> (top right in Chrome).</li>
      <li>Tap <b>Add to Home screen</b> or <b>Install app</b>.</li>
      <li>Tap <b>Install</b> or <b>Add</b>.</li>`,
    computer: `<li>In Chrome or Edge, click the install icon at the right end of the address bar, or choose <b>Install Squaroku</b> from the browser menu.</li>
      <li>In Safari on a Mac, choose <b>File → Add to Dock</b>.</li>`,
  };
  function showInstall(from) {
    if (installPrompt) {
      const prompt = installPrompt;
      installPrompt = null;
      trackEvent("install_opened", { from, method: "prompt" });
      prompt.prompt();
      prompt.userChoice.then(({ outcome }) => trackEvent("install_choice", { outcome })).catch(() => {});
      return;
    }
    const device = installDevice();
    trackEvent("install_opened", { from, method: "steps", device });
    openModal(`<h2 id="installTitle">Add to Home Screen</h2>
       <p>Open Squaroku from its own icon, full screen like an app. It works offline too.</p>
       <ol class="install-steps">${INSTALL_STEPS[device]}</ol>
       <button class="btn" id="installDoneBtn">GOT IT</button>`, () => {
      $("#installDoneBtn").onclick = closeModal;
      $("#installDoneBtn").focus();
    });
  }
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    installPrompt = event;
  });
  window.addEventListener("appinstalled", () => {
    installPrompt = null;
    trackEvent("app_installed");
  });

  function showFeedback() {
    trackEvent("feedback_opened");
    openModal(`<h2 id="feedbackTitle">Send feedback</h2>
       <p>Ideas, bugs or Squarokus that felt wrong: we read everything.</p>
       <label class="visually-hidden" for="feedbackText">Your feedback</label>
       <textarea id="feedbackText" rows="5" maxlength="1500" placeholder="Your feedback or suggestion"></textarea>
       <button class="btn" id="feedbackSendBtn">SEND EMAIL</button>
       <button class="btn ghost" id="feedbackCancelBtn">CANCEL</button>
       <p class="sub">This opens your email app. You can also write to <b>${FEEDBACK_EMAIL}</b>.</p>`, () => {
      $("#feedbackCancelBtn").onclick = closeModal;
      $("#feedbackSendBtn").onclick = () => {
        const text = $("#feedbackText").value.trim();
        const details = [`Squaroku: ${PUZZLE_NAME}`, `Level: ${DIFFICULTIES[DIFFICULTY].label}`,
          `Game version: ${GAME_VERSION}`, `Platform: ${PLATFORM}`, `Browser: ${navigator.userAgent || "unknown"}`];
        const body = `${text}\n\n---\n${details.join("\n")}`;
        trackEvent("feedback_sent", { length: text.length });
        closeModal();
        location.href = `mailto:${FEEDBACK_EMAIL}?subject=${encodeURIComponent("Squaroku feedback")}&body=${encodeURIComponent(body)}`;
      };
      $("#feedbackText").focus();
    });
  }

  // In regions that previously required opt-in, measure without analytics cookies
  // unless the player has explicitly enabled them. Never override a saved refusal.
  function analyticsStorage(choice) {
    if (choice === "granted") return "granted";
    let zone;
    try {
      zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    } catch (error) {
      console.warn("Could not determine analytics region", error);
    }
    const restricted = !zone || /^(Europe|Arctic)\/|^Atlantic\/(Reykjavik|Canary|Madeira|Azores|Faroe)$|^Asia\/(Nicosia|Famagusta)$|^Indian\/(Reunion|Mayotte)$|^America\/(Guadeloupe|Martinique|Cayenne|St_Barthelemy|Marigot)$|^(Etc\/)?(UTC|GMT|UCT|Universal|Zulu)/.test(zone);
    return restricted ? "denied" : "granted";
  }

  function applyAnalytics(choice) {
    const enabled = choice !== "denied";
    $("#analyticsBtn").setAttribute("aria-pressed", String(enabled));
    const wasDisabled = window[`ga-disable-${MEASUREMENT_ID}`];
    window[`ga-disable-${MEASUREMENT_ID}`] = !enabled;
    if (!enabled) return;
    if (window.gtag) {
      if (wasDisabled) window.gtag("consent", "update", { analytics_storage: analyticsStorage(choice) });
      return;
    }

    window.dataLayer = window.dataLayer || [];
    window.gtag = function () { window.dataLayer.push(arguments); };
    window.gtag("consent", "default", {
      analytics_storage: analyticsStorage(choice),
      ad_storage: "denied", ad_user_data: "denied", ad_personalization: "denied",
    });
    window.gtag("js", new Date());
    window.gtag("config", MEASUREMENT_ID, { page_location: pageUrl().href });
    const script = document.createElement("script");
    script.async = true;
    script.src = `https://www.googletagmanager.com/gtag/js?id=${MEASUREMENT_ID}`;
    document.head.appendChild(script);
  }

  function setupAnalytics() {
    if (PREVIEW || (!IS_APP && ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname))) return;
    const button = $("#analyticsBtn");
    try {
      applyAnalytics(localStorage.getItem(ANALYTICS_CONSENT_KEY));
    } catch (error) {
      console.warn("Could not start analytics", error);
      return;
    }
    button.hidden = false;
    button.onclick = () => {
      const enabled = button.getAttribute("aria-pressed") !== "true";
      const choice = enabled ? "enabled" : "denied";
      try {
        localStorage.setItem(ANALYTICS_CONSENT_KEY, choice);
      } catch (error) {
        console.warn("Could not save analytics choice", error);
        toast("Couldn't save your analytics choice.");
        return;
      }
      applyAnalytics(choice);
      if (!enabled) {
        for (const cookie of document.cookie.split(";")) {
          const name = cookie.split("=")[0].trim();
          if (!name.startsWith("_ga")) continue;
          const domain = location.hostname.replace(/^www\./, "");
          for (const suffix of ["", `; domain=${domain}`, `; domain=.${domain}`]) {
            document.cookie = `${name}=; Max-Age=0; path=/${suffix}`;
          }
        }
      }
      toast(enabled ? "Google Analytics is on." : "Google Analytics is off.");
    };
  }

  // ---------- home ----------
  function goHome() {
    if (!canLeave()) return;
    const home = new URL(location.href);
    for (const param of ["difficulty", "p", "v", "mode", "challenge", "time", "hints"]) home.searchParams.delete(param);
    home.hash = "";
    location.href = home.href;
  }

  const todaySolved = () => {
    const today = DAILY_OFFSET + todayDailyNo();
    return isCompleted(MODE, VERSION, today);
  };

  const CALENDAR_ICON = `<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/></svg>`;
  const PHONE_ICON = `<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="2.5" width="12" height="19" rx="2.5"/><path d="M12 7v7M9 11l3 3 3-3M10.5 18.5h3"/></svg>`;
  const ACCOUNT_ICON = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 18a5 5 0 0 1 0-10 6 6 0 0 1 11.3 1.5A4.3 4.3 0 0 1 17.5 18Z"/><path d="M12 15.5v-5M9.8 12.6 12 10.4l2.2 2.2"/></svg>`;
  const PIECES_ICON = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4z"/><path d="M13 13h7v7h-7z" stroke-dasharray="2.5 2"/></svg>`;
  // A signed-in player's first name (set by cloud.js), remembered so Home greets them before sign-in finishes loading.
  const PLAYER_NAME_KEY = "squaroku-player-name";
  let playerName = "";
  try { if (!PREVIEW) playerName = localStorage.getItem(PLAYER_NAME_KEY) || ""; } catch (error) {}
  function setPlayerName(name) {
    name = String(name || "").trim().slice(0, 24);
    if (PREVIEW || name === playerName) return;
    playerName = name;
    try {
      if (name) localStorage.setItem(PLAYER_NAME_KEY, name); else localStorage.removeItem(PLAYER_NAME_KEY);
    } catch (error) {
      console.warn("Could not save the player's name", error);
    }
    if (IS_HOME) renderHome();
    if (statsView === "result") renderResult();
  }

  const SOLVED_PILL = `<span class="solved-pill">${TICK_ICON}Solved</span>`;
  const greeting = (words) => `${words}${playerName ? `, ${playerName.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)}` : ""}!`;

  // Counts shown on Home and the solve screen.
  function progressCounts() {
    const history = loadAttempts() || [];
    const { played, streak, maxStreak } = statsSummary(history);
    const numberOf = (key) => key.startsWith(`${MODE}:${VERSION}:`) ? Number(key.split(":").pop()) : NaN;
    const completedNos = Object.keys(completed).map(numberOf).filter(Number.isInteger);
    const dailiesDone = completedNos.filter((number) => number > DAILY_OFFSET).length;
    const puzzlesDone = new Set(completedNos.filter((number) => number <= MAX_PUZZLE_NO));
    // Tried counts each numbered puzzle once, however many times or levels it was played.
    const tried = new Set([...puzzlesDone, ...history.map((entry) => numberOf(entry.puzzle))
      .filter((number) => Number.isInteger(number) && number <= MAX_PUZZLE_NO)]);
    const percent = tried.size ? Math.round((100 * puzzlesDone.size) / tried.size) : 0;
    return { played, streak, maxStreak, dailiesDone, tried: tried.size, solved: puzzlesDone.size, percent };
  }

  function statsPanelHTML(kind, id, counts) {
    const stat = (icon, value, label) => `<div><i aria-hidden="true">${icon}</i><b>${value}</b><span>${label}</span></div>`;
    // Home and the solve screen make each panel a button that opens Statistics; on Statistics it is plain.
    const open = (label) => id ? `button class="home-stats ${kind}" id="${id}" aria-label="${label}"` : `div class="home-stats ${kind}" role="group" aria-label="${label}"`;
    const close = id ? "button" : "div";
    return kind === "daily" ? `<${open("Daily Squaroku statistics")}>
        <span class="panel-title">Daily Squaroku</span>
        ${stat(TICK_ICON, counts.dailiesDone, "Solved")}
        ${stat("🔥", counts.streak, "Current streak")}
        ${stat("🏆", counts.maxStreak, "Max streak")}
      </${close}>` : `<${open("Anytime Squaroku statistics")}>
        <span class="panel-title">Anytime Squaroku</span>
        ${stat("🧩", counts.tried, "Tried")}
        ${stat(TICK_ICON, counts.solved, "Solved")}
        ${stat("🎯", `${counts.percent}%`, "Solve rate")}
      </${close}>`;
  }
  const TILE_ARROW = `<svg class="tile-arrow" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>`;

  function latestDraft() {
    try {
      const drafts = readDrafts();
      const attempts = loadAttempts() || [];
      let latest = null;
      for (const [key, draft] of Object.entries(drafts)) {
        const [, , level, num] = key.split(":");
        const number = Number(num);
        if (!Number.isSafeInteger(number) || number <= 0 || number === DAILY_OFFSET ||
            number > DAILY_OFFSET + todayDailyNo() + 1 || !Object.hasOwn(DIFFICULTIES, level) ||
            key !== puzzleKey(MODE, VERSION, number, level) || isCompleted(MODE, VERSION, number) ||
            !Number.isFinite(draft?.updated) || !attempts.some((a) => a.id === draft.id && a.puzzle === key && a.dots === null)) continue;
        if (!latest || latest.updated <= draft.updated) latest = { number, level, updated: draft.updated };
      }
      return latest;
    } catch (error) {
      draftWarning(error);
      return null;
    }
  }

  function renderHome() {
    const counts = progressCounts();
    const { played } = counts;
    const daily = todayDailyNo();
    const solved = todaySolved();
    const next = findUncompleted(MODE, 1);
    const draft = latestDraft();
    const fresh = !played && !counts.solved && !counts.dailiesDone;
    const homeLevel = fresh && !draft && !Object.keys(completed).length && !requestedDifficulty
      && !Object.hasOwn(DIFFICULTIES, savedDifficulty) ? "beginner" : DIFFICULTY;
    const resumeDaily = draft?.number === DAILY_OFFSET + daily && draft.level === homeLevel;
    const resumeNext = draft?.number === next && draft.level === homeLevel;
    const separateResume = draft && !resumeDaily && !resumeNext;
    const resumeName = draft && (draft.number > DAILY_OFFSET ? `Daily #${draft.number - DAILY_OFFSET}` : `Squaroku #${draft.number}`);
    $("#home").classList.toggle("first-visit", fresh);
    $("#home").innerHTML = `
      <div class="home-welcome">
        ${!fresh || playerName ? `<h2>${greeting(played ? "Welcome back" : "Welcome")}</h2>` : ""}
        ${fresh ? `<p>Cover each dot with the piece of the same colour. Fill the square.</p>` : ""}
      </div>
      ${separateResume ? `<button id="resumeBtn">Resume ${resumeName} · ${DIFFICULTIES[draft.level].label} →</button>` : ""}
      <button class="home-tile daily" id="homeDailyBtn">${CALENDAR_ICON}
        <span><span class="tile-title">${resumeDaily ? "Resume" : fresh ? "Play today" : "Today's Squaroku"}</span>
        <span class="tile-sub">${fresh || resumeDaily ? `Daily #${daily}` : "🌍 Everyone"} · ${new Date().toLocaleDateString(undefined, { day: "numeric", month: "short" })}</span></span>
        ${solved ? SOLVED_PILL : TILE_ARROW}
      </button>
      ${counts.dailiesDone ? statsPanelHTML("daily", "homeDailyStatsBtn", counts) : ""}
      <button class="home-tile next" id="homeNextBtn">${PIECES_ICON}
        <span><span class="tile-title">${resumeNext ? "Resume" : "Squaroku"} #${next}</span>
        <span class="tile-sub">Play anytime</span></span>
        ${TILE_ARROW}
      </button>
      ${counts.tried ? statsPanelHTML("next", "homeStatsBtn", counts) : ""}
      <button class="home-tile challenge" id="homeChallengeBtn">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 21V4c6-4 10 4 16 0v11c-6 4-10-4-16 0"/></svg>
        <span><span class="tile-title">Challenge a friend</span>
        <span class="tile-sub">Same puzzle. Fastest time wins.</span></span>
        ${TILE_ARROW}
      </button>
      <div class="home-links">
        ${homeLevel === "beginner" || counts.solved || counts.dailiesDone ? "" : `<button class="home-beginner" id="homeBeginnerBtn">Try Beginner</button>`}
        <button class="home-signin" id="homeSignInBtn">${ACCOUNT_ICON}Sign in</button>
      </div>
      ${CAN_INSTALL && IS_PHONE && counts.solved + counts.dailiesDone >= 2 ? `<button class="home-install" id="homeInstallBtn">${PHONE_ICON}Add to Home Screen</button>` : ""}`;
    const action = (name) => trackEvent("home_action", { action: name, difficulty: homeLevel });
    if (separateResume) $("#resumeBtn").onclick = () => {
      trackEvent("home_action", { action: "resume", difficulty: draft.level });
      changeGame(MODE, draft.number, true, draft.level);
    };
    $("#homeSignInBtn").onclick = () => window.squarokuCloud?.open();
    const installBtn = $("#homeInstallBtn");
    if (installBtn) installBtn.onclick = () => showInstall("home");
    $("#homeDailyBtn").onclick = () => { action(resumeDaily ? "resume" : "daily"); changeGame(MODE, DAILY_OFFSET + todayDailyNo(), true, homeLevel); };
    $("#homeNextBtn").onclick = () => { action(resumeNext ? "resume" : "next"); changeGame(MODE, next, true, homeLevel); };
    $("#homeChallengeBtn").onclick = () => { action("challenge"); chooseChallenge(); };
    const beginnerBtn = $("#homeBeginnerBtn");
    if (beginnerBtn) beginnerBtn.onclick = () => { action("beginner"); changeGame(MODE, next, true, "beginner"); };
    for (const id of ["#homeStatsBtn", "#homeDailyStatsBtn"]) {
      const button = $(id);
      if (button) button.onclick = () => { action("stats"); showStats(); };
    }
  }

  // ---------- boot ----------
  const menuBtn = $("#menuBtn");
  const gameMenu = $("#gameMenu");
  $("#puzzleNumber").textContent = IS_DAILY || isChallenge ? PUZZLE_NAME : `Squaroku #${PUZZLE_NO}`;
  $("#puzzleNumber").dataset.short = PUZZLE_NAME;
  $("#puzzleNumber").classList.toggle("long", PUZZLE_NAME.length > 8);
  for (const [difficulty, options] of Object.entries(DIFFICULTIES)) {
    const option = document.createElement("option");
    option.value = difficulty;
    const guidance = difficulty === "beginner" && !isChallenge ? " (guided)" : "";
    option.textContent = `${options.label}${guidance} · ${options.clues} starting dots`;
    difficultySelect.appendChild(option);
  }
  difficultySelect.onchange = () => {
    if (!isChallenge && state === "ready" && difficultySelect.value !== DIFFICULTY) {
      trackEvent("level_changed", { from: DIFFICULTY, to: difficultySelect.value });
      changeGame(MODE, PUZZLE_NO, false, difficultySelect.value);
    }
    updateControls();
  };
  // A disabled select ignores taps, so its wrapper explains how to unlock it.
  difficultyWrap.onclick = () => {
    if (isChallenge) return toast("Both players start at the same level");
    if (state !== "ready") toast(state === "running" ? "Tap Start over to change the level" : "Tap Play again to change the level");
  };
  const pickerBtn = $("#pickerBtn");
  const picker = $("#puzzlePicker");
  function updatePuzzleStatus() {
    $("#puzzleStatus").hidden = state !== "won" && (isChallenge || !isCompleted(MODE, VERSION, PUZZLE_NO));
    $("#puzzleStatus").textContent = "Solved";
    $(".puzzle-label").title = $("#puzzleNumber").textContent
      + ($("#puzzleStatus").hidden ? "" : ` · ${$("#puzzleStatus").textContent}`);
    pickerBtn.setAttribute("aria-label", `Choose puzzle: ${$(".puzzle-label").title}`);
  }
  updatePuzzleStatus();
  // On a daily puzzle the arrows move between daily puzzles, up to today's.
  const firstNo = IS_DAILY ? DAILY_OFFSET + 1 : 1;
  const lastNo = IS_DAILY ? DAILY_OFFSET + todayDailyNo() : MAX_PUZZLE_NO;
  function goToPuzzle(number) {
    if (number === PUZZLE_NO) closePicker();
    else if (number >= firstNo && number <= lastNo) changeGame(MODE, number);
  }
  for (const button of [$("#prevPuzzleBtn"), $("#pickerPrev")]) {
    button.disabled = PUZZLE_NO <= firstNo;
    button.onclick = () => goToPuzzle(PUZZLE_NO - 1);
  }
  for (const button of [$("#nextPuzzleBtn"), $("#pickerNext")]) {
    button.disabled = PUZZLE_NO >= lastNo;
    button.onclick = () => goToPuzzle(PUZZLE_NO + 1);
  }
  if (IS_DAILY) {
    $("#prevPuzzleBtn").setAttribute("aria-label", "Previous daily Squaroku");
    $("#nextPuzzleBtn").setAttribute("aria-label", "Next daily Squaroku");
    $("#pickerTitle").textContent = "Choose a Daily";
  }
  const jumpNumber = $("#jumpNumber");
  const offset = IS_DAILY ? DAILY_OFFSET : 0;
  function closePicker(restoreFocus = true) {
    picker.hidden = true;
    pickerBtn.setAttribute("aria-expanded", "false");
    if (restoreFocus) pickerBtn.focus();
  }
  picker.hidden = true;
  pickerBtn.onclick = () => {
    if (!picker.hidden) return closePicker();
    const nearby = $("#nearbyPuzzles");
    nearby.textContent = "";
    const start = Math.max(firstNo, Math.min(PUZZLE_NO - 2, lastNo - 4));
    for (let number = start; number <= Math.min(start + 4, lastNo); number++) {
      const button = document.createElement("button");
      const solved = isCompleted(MODE, VERSION, number);
      button.textContent = `${number - offset}${solved ? " ✓" : ""}`;
      button.setAttribute("aria-label", `${IS_DAILY ? "Daily" : "Puzzle"} #${number - offset}${solved ? ", solved" : ""}`);
      if (number === PUZZLE_NO) button.setAttribute("aria-current", "true");
      button.onclick = () => goToPuzzle(number);
      nearby.appendChild(button);
    }
    jumpNumber.value = "";
    $("#jumpError").textContent = "";
    picker.hidden = false;
    pickerBtn.setAttribute("aria-expanded", "true");
    $("#pickerClose").focus();
  };
  $("#pickerClose").onclick = () => closePicker();
  $("#puzzleJump").onsubmit = (event) => {
    event.preventDefault();
    const value = jumpNumber.value.trim();
    if (!/^[1-9]\d*$/.test(value) || Number(value) > lastNo - offset) {
      $("#jumpError").textContent = `Enter a number from 1 to ${lastNo - offset}.`;
      jumpNumber.focus();
      return;
    }
    goToPuzzle(Number(value) + offset);
  };
  function dismissPicker(e) {
    if (!picker.hidden && !e.target.closest("#puzzleNav")) closePicker(false);
  }
  document.addEventListener("pointerdown", dismissPicker);
  document.addEventListener("focusin", dismissPicker);
  function setMenuOpen(open) {
    gameMenu.hidden = !open;
    menuBtn.setAttribute("aria-expanded", String(open));
  }
  menuBtn.onclick = () => setMenuOpen(gameMenu.hidden);
  document.addEventListener("click", (e) => {
    if (!e.target.closest(".menu-wrap")) setMenuOpen(false);
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !picker.hidden) {
      closePicker();
      return;
    }
    if (guideOpen && (e.key === "ArrowRight" || e.key === "ArrowLeft")) {
      e.preventDefault();
      setGuideStep(guideStep + (e.key === "ArrowRight" ? 1 : -1), true);
      return;
    }
    if (e.key === "Escape" && (pausedAt !== null || resultsOpen || guideOpen)) {
      closeModal();
      return;
    }
    if (e.key === "Escape" && !gameMenu.hidden) {
      setMenuOpen(false);
      menuBtn.focus();
      return;
    }
    if (e.key === "Escape" && statsReturn) closeStats(true);
  });
  $("#newGameBtn").onclick = () => { setMenuOpen(false); nextGame(); };
  $("#sharePuzzleBtn").onclick = () => {
    setMenuOpen(false);
    trackEvent("share", { content: "puzzle" });
    return shareMessage(`🧩 Can you solve Squaroku ${PUZZLE_NAME} (${DIFFICULTIES[DIFFICULTY].label})?\n👉 ${shareUrl("puzzle")}`, "Copied Squaroku link to clipboard");
  };
  finishedNextBtn.onclick = () => nextGame();
  $("#playAgainBtn").onclick = () => {
    trackEvent("play_again", { from: state });
    reset();
    if (isChallenge) startGame();
  };
  $("#installBtn").hidden = !CAN_INSTALL;
  $("#installBtn").onclick = () => { setMenuOpen(false); showInstall("menu"); };
  $("#feedbackBtn").onclick = () => { setMenuOpen(false); showFeedback(); };
  helpBtn.onclick = () => { setMenuOpen(false); showGuide(); };
  helpIconBtn.onclick = showGuide;
  if (!isChallenge) hintBtn.onclick = DIFFICULTY === "beginner" ? showMe : addDot;
  startOverBtn.onclick = startOver;
  $("#undoBtn").onclick = undoMove;
  $("#statsBtn").onclick = () => { setMenuOpen(false); trackEvent("stats_opened"); showStats(); };
  $("#cbBtn").onclick = () => {
    colorblind = !colorblind;
    try { localStorage.setItem(CB_KEY, colorblind ? "1" : "0"); } catch (error) {
      console.warn("Could not save colour-blind preference", error);
      toast("Colour-blind preference could not be saved");
    }
    updateSymbols();
    trackEvent("colorblind_toggled", { on: colorblind });
  };
  $("#clockBtn").setAttribute("aria-pressed", showClock);
  $("#clockBtn").onclick = () => {
    showClock = !showClock;
    try { localStorage.setItem(CLOCK_KEY, showClock ? "1" : "0"); } catch (error) {
      console.warn("Could not save clock preference", error);
      toast("Clock preference could not be saved");
    }
    $("#clockBtn").setAttribute("aria-pressed", showClock);
    updateClock();
    trackEvent("clock_toggled", { on: showClock });
  };
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) stopExample();
    updateClock();
    if (document.hidden) saveDraft();
    else if (IS_HOME) renderHome();
  });
  $("#accountBtn").onclick = () => { setMenuOpen(false); window.squarokuCloud?.open(); };
  function progressChanged(key) {
    if (IS_HOME && key === DRAFTS_KEY) renderHome();
    if (key === COMPLETED_KEY || key === null) {
      const latest = loadCompleted();
      if (latest) {
        completed = latest;
        updatePuzzleStatus();
        if (IS_HOME) renderHome();
        refreshStats();
      }
    }
    if (key === ATTEMPTS_KEY || key === RESULTS_KEY || key === null) refreshStats();
  }
  function refreshStats() {
    if (statsView === "result") renderResult();
    else if (statsView === "stats") $("#statisticsContent").innerHTML = statsHTML();
  }
  window.addEventListener("storage", (event) => {
    if (event.storageArea !== localStorage) return;
    if (event.key === ANALYTICS_CONSENT_KEY && !$("#analyticsBtn").hidden) applyAnalytics(event.newValue);
    progressChanged(event.key);
  });
  // Progress arrived from the player's account (cloud.js).
  window.addEventListener("squaroku:synced", () => progressChanged(null));
  window.addEventListener("hashchange", () => location.reload());
  window.addEventListener("pagehide", () => {
    stopExample();
    saveDraft();
    if (state === "running") {
      trackEvent("puzzle_left", { difficulty: DIFFICULTY, added_dots: hints, show_me_hints: showMeHints,
        filled: filledCount(), duration_s: attemptSeconds() });
    }
  });
  // Large text can wrap the toolbar onto another row without resizing the window.
  if (window.ResizeObserver) new ResizeObserver(layout).observe(play);
  else window.addEventListener("resize", layout);
  window.visualViewport && window.visualViewport.addEventListener("resize", () => {
    if (window.visualViewport.scale === 1) layout();
  });

  // The service worker (sw.js) keeps a copy of the game for offline play and the Home Screen.
  if (!IS_APP && !PREVIEW && window.isSecureContext && navigator.serviceWorker) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("sw.js").catch((error) => console.warn("Offline copy unavailable", error));
    });
  }

  setupAnalytics();
  pieces.forEach(paintPiece);
  updateSymbols();
  reset();
  if (!IS_HOME && !isChallenge && QUERY.get("level-change") !== "replay") {
    if (isCompleted(MODE, VERSION, PUZZLE_NO)) showSolved();
    else restoreDraft();
  }
  const invitation = targetSeconds !== null;
  $("#home").hidden = !IS_HOME && !invitation;
  timerWrap.hidden = IS_HOME || invitation;
  play.hidden = IS_HOME || invitation;
  $("#homeMenuBtn").hidden = IS_HOME;
  $("#homeMenuBtn").onclick = () => { setMenuOpen(false); goHome(); };
  $("#newGameBtn").hidden = IS_HOME || isChallenge;
  $("#sharePuzzleBtn").hidden = IS_HOME || isChallenge;
  if (isChallenge) {
    timerWrap.classList.add("challenge");
    $("#clockBtn").hidden = true;
    finishedNextBtn.textContent = "Results";
    finishedNextBtn.setAttribute("aria-label", "Challenge results");
    finishedNextBtn.onclick = showChallengeResult;
    if (invitation) showInvitation();
    else startGame();
  }
  if (IS_HOME) {
    if (requestedDifficulty !== null) {
      try { localStorage.setItem(DIFFICULTY_KEY, DIFFICULTY); } catch (error) { console.warn("Could not save difficulty preference", error); }
    }
    renderHome();
  }
  trackEntry();
  // Help never opens by itself; the ? button is highlighted until a new player opens the guide or solves a puzzle.
  let guideSeen = false;
  try {
    guideSeen = localStorage.getItem(GUIDE_SEEN_KEY) === "1";
  } catch (error) {
    console.warn("Could not check whether the picture guide was seen", error);
  }
  const beginnerPlay = DIFFICULTY === "beginner" && !IS_HOME;
  document.body.classList.toggle("beginner", beginnerPlay);
  helpIconBtn.classList.toggle("attention", !guided && !guideSeen && (beginnerPlay || Object.keys(completed).length === 0));
  showExample();
  if (example) {
    document.addEventListener("pointerdown", stopExample, true);
    document.addEventListener("keydown", stopExample, true);
    document.addEventListener("click", stopExample, true);
  }

  // Shared with cloud.js and the Android app link handler.
  window.squarokuGame = { canLeave, openModal, closeModal, toast, track: trackEvent, closeMenu: () => setMenuOpen(false), setPlayerName, setAccount, preview: PREVIEW };

  // Test hook (used by automated tests; harmless in production).
  window.__squaroku = { get state() { return state; }, pieces, get occ() { return occ; }, get layout() { return L; }, ANSWER, CLUES, TARGET, refresh, boardCells };
})();
