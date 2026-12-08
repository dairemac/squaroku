# Squaroku

Fit nine pieces into the 6×6 board using as few added clue dots as possible. There is no timer or points score.

Drag pieces onto the board; tap to rotate clockwise or double-tap to rotate counter-clockwise. A dot must be covered by the matching coloured piece. Add a dot using the green + button when stuck; the limit is 18 dots including the starting clues. Clear returns placed pieces to the tray without removing added dots. A reminder can appear after repeated moves without progress.

How to play opens on a player's first visit and remains available from the menu and the ? button. Colour-blind mode is in the menu.

The full-screen results show a playful title, added dots, Played, Win %, Streak, Max streak, and a horizontal chart of completions at each dot count. Titles are Dotless Expert (0), Puzzle Pro (1), Sharp Thinker (2), Clever Solver (3), Nicely Done (4), Looking Good (5–6), Keep It Rolling (7–9), Way to Go (10–12), and Good Job (13+).

Played counts attempts from the first piece interaction or added dot. Every completed attempt counts in the chart, including replays. An unfinished attempt counts as a non-win and breaks the streak. One completion is one streak step, not a calendar day. Previously stored best results are included once, but are not used to invent a streak; earlier completions with no recorded dot count remain marked separately. Results and preferences are stored locally in the browser, not shared between devices.

Puzzle links use a fragment, for example `https://squaroku.com/#10`, rather than query parameters. The fragment identifies the puzzle; a link without any identifier cannot identify a particular puzzle. Old `?p=`, `?v=` and `?mode=` links are converted to the current normal puzzle. Black Squares remains hidden.

Browse puzzles with the arrows or use New game to find the next unsolved puzzle. Use Share puzzle in the menu at any time; sharing a result also includes its puzzle link.

Run locally: `python3 -m http.server` then open http://localhost:8000

Run regression checks: `node --test tests/game.test.js`
