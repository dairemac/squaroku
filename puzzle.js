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
  // Each puzzle shuffles these pairs. Colour-blind mode adds symbols without changing colours.
  palette: [
    { bg: "#000000", sym: "circle" }, { bg: "#0f766e", sym: "square" },
    { bg: "#f472b6", sym: "triangle" }, { bg: "#38bdf8", sym: "diamond" },
    { bg: "#fde047", sym: "star" }, { bg: "#65a30d", sym: "plus" },
    { bg: "#581c87", sym: "heart" }, { bg: "#78350f", sym: "cross" },
    { bg: "#6366f1", sym: "half" },
  ],
};
