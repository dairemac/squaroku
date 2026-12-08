# Squaroku

Fit nine pieces into the 6×6 board using as few added clue dots as possible. There is no timer or points score.

Drag pieces onto the board; tap to rotate clockwise or double-tap to rotate counter-clockwise. A dot must be covered by the matching coloured piece. Add a dot using the green + button when stuck; the limit is 18 dots including the starting clues. Clear returns placed pieces to the tray without removing added dots. A reminder can appear after repeated moves without progress.

How to play opens on a player's first visit and remains available from the menu and the ? button. Colour-blind mode is in the menu.

The result shows how many dots were added and a breakdown of completed puzzles by added-dot count. Each puzzle appears once at its best result, so replaying can improve it. Earlier completions remain marked, but their dot counts were not recorded and cannot be reconstructed. Results and preferences are stored locally in the browser, not shared between devices.

Puzzle links use a fragment, for example `https://squaroku.com/#10`, rather than query parameters. The fragment identifies the puzzle; a link without any identifier cannot identify a particular puzzle. Old `?p=`, `?v=` and `?mode=` links are converted to the current normal puzzle. Black Squares remains hidden.

Browse puzzles with the arrows or use New game to find the next unsolved puzzle. Use Share puzzle in the menu at any time; sharing a result also includes its puzzle link.

Run locally: `python3 -m http.server` then open http://localhost:8000

Run regression checks: `node --test tests/game.test.js`
