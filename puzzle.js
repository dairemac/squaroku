// Puzzle definition. Phase 2 can swap this for a daily puzzle fetched from a server.
// Shapes are [row, col] cells; pieces may only be rotated (never mirrored).
window.SQUZZLE_PUZZLE = {
  id: 1,
  size: 6,
  seconds: 180,
  pieces: [
    { shape: "I", color: "#3d8fd6", cells: [[0, 0], [0, 1], [0, 2], [0, 3]] },
    { shape: "O", color: "#c9b458", cells: [[0, 0], [0, 1], [1, 0], [1, 1]] },
    { shape: "O", color: "#f0913a", cells: [[0, 0], [0, 1], [1, 0], [1, 1]] },
    { shape: "T", color: "#9a5fc4", cells: [[0, 0], [0, 1], [0, 2], [1, 1]] },
    { shape: "T", color: "#e26aa0", cells: [[0, 0], [0, 1], [0, 2], [1, 1]] },
    { shape: "S", color: "#6aaa64", cells: [[0, 1], [0, 2], [1, 0], [1, 1]] },
    { shape: "Z", color: "#e4664f", cells: [[0, 0], [0, 1], [1, 1], [1, 2]] },
    { shape: "L", color: "#27b3a7", cells: [[0, 0], [1, 0], [2, 0], [2, 1]] },
    { shape: "J", color: "#3b4a6b", cells: [[0, 1], [1, 1], [2, 1], [2, 0]] },
  ],
};
