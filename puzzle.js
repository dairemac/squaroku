// Puzzle settings. Each puzzle number (?p=N) is generated from a seed, so everyone
// playing the same number gets the same clues. Pieces may only be rotated, never mirrored.
window.SQUAROKU_PUZZLE = {
  size: 6,
  clues: 5, // target clue count; fewer = harder (the generator adds more if needed for one answer)
  pieces: [
    { shape: "I", cells: [[0, 0], [0, 1], [0, 2], [0, 3]] },
    { shape: "O", cells: [[0, 0], [0, 1], [1, 0], [1, 1]] },
    { shape: "O", cells: [[0, 0], [0, 1], [1, 0], [1, 1]] },
    { shape: "T", cells: [[0, 0], [0, 1], [0, 2], [1, 1]] },
    { shape: "T", cells: [[0, 0], [0, 1], [0, 2], [1, 1]] },
    { shape: "S", cells: [[0, 1], [0, 2], [1, 0], [1, 1]] },
    { shape: "Z", cells: [[0, 0], [0, 1], [1, 1], [1, 2]] },
    { shape: "L", cells: [[0, 0], [1, 0], [2, 0], [2, 1]] },
    { shape: "J", cells: [[0, 1], [1, 1], [2, 1], [2, 0]] },
  ],
  // One entry per piece, same order. "fg" is the symbol colour used in colour-blind mode.
  palettes: {
    // Chosen so every pair differs clearly (CIEDE2000 ≥ 30) and each stands out on the empty board.
    normal: [
      { bg: "#5db1fb" }, { bg: "#ecc31a" }, { bg: "#f7742f" }, { bg: "#8a1e6e" }, { bg: "#f070ea" },
      { bg: "#237a1e" }, { bg: "#7a4113" }, { bg: "#14d4a4" }, { bg: "#1b4f8a" },
    ],
    // Okabe-Ito colour-blind-safe palette plus symbols, so pairs never rely on colour alone.
    colorblind: [
      { bg: "#0072B2", fg: "#fff", sym: "●" }, { bg: "#F0E442", fg: "#000", sym: "■" },
      { bg: "#E69F00", fg: "#000", sym: "▲" }, { bg: "#CC79A7", fg: "#000", sym: "◆" },
      { bg: "#000000", fg: "#fff", sym: "★" }, { bg: "#009E73", fg: "#fff", sym: "✚" },
      { bg: "#D55E00", fg: "#fff", sym: "♥" }, { bg: "#56B4E9", fg: "#000", sym: "✖" },
      { bg: "#8a8a8a", fg: "#fff", sym: "◐" },
    ],
  },
};
