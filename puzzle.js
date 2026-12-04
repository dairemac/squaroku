// Puzzle settings. Each puzzle number (?p=N) is generated from a seed, so everyone
// playing the same number gets the same clues. Pieces may only be rotated, never mirrored.
window.SQUZZLE_PUZZLE = {
  size: 6,
  seconds: 180,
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
  blockedMode: {
    pieces: [0, 1, 2, 3, 4, 5, 6],
    blocked: [[1, 2], [2, 2], [3, 1], [3, 2], [4, 5], [5, 3], [5, 4], [5, 5]],
  },
  // One entry per piece, same order. "fg" is the symbol colour used in colour-blind mode.
  palettes: {
    normal: [
      { bg: "#3d8fd6" }, { bg: "#c9b458" }, { bg: "#f0913a" }, { bg: "#9a5fc4" }, { bg: "#e26aa0" },
      { bg: "#6aaa64" }, { bg: "#e4664f" }, { bg: "#27b3a7" }, { bg: "#3b4a6b" },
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
