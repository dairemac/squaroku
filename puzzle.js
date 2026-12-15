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
    // Picked so every pair stays clearly apart, including for colour-blind eyes; each puzzle shuffles them.
    normal: [
      { bg: "#000000" }, { bg: "#0f766e" }, { bg: "#f472b6" }, { bg: "#38bdf8" }, { bg: "#fde047" },
      { bg: "#65a30d" }, { bg: "#581c87" }, { bg: "#78350f" }, { bg: "#6366f1" },
    ],
    // Colour-blind colours are spread further apart and add symbols, so pairs never rely on colour alone.
    colorblind: [
      { bg: "#000000", fg: "#fff", sym: "●" }, { bg: "#f97316", fg: "#000", sym: "■" },
      { bg: "#4b5563", fg: "#fff", sym: "▲" }, { bg: "#92400e", fg: "#fff", sym: "◆" },
      { bg: "#a78bfa", fg: "#000", sym: "★" }, { bg: "#0d9488", fg: "#fff", sym: "✚" },
      { bg: "#7e22ce", fg: "#fff", sym: "♥" }, { bg: "#fde047", fg: "#000", sym: "✖" },
      { bg: "#34d399", fg: "#000", sym: "◐" },
    ],
  },
};
