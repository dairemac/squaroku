# Squaroku

Fit nine pieces into the 6×6 board using as few added clue dots as possible. Every Squaroku has exactly one correct answer. There is no timer or points score.

Drag pieces onto the board; tap to rotate clockwise or double-tap to rotate counter-clockwise. A dot must be covered by the matching coloured piece; an outlined circle marks a match and a red cross marks a wrong colour. Use Add dot when stuck; after the first dot, the button shows how many you have added inside a circle and can still be tapped to add another. The limit is 18 dots including the starting clues. Clear returns placed pieces to the tray without removing added dots. A reminder can appear after repeated moves without progress.

Puzzles 1–5 are labelled as having extra starting dots to help players learn. They start with at least 10, 9, 8, 7 and 6 dots respectively, gradually introducing the usual difficulty from puzzle 6 onwards. The extra dots are deterministic and preserve the original answer. Earlier saved results are retained, including results earned with different starting dots.

How to play opens every time a puzzle is opened until the player has solved 5 puzzles, then again on every 10th solve. It remains available from the menu and the ? button. Colour-blind mode is in the menu.

The full-screen results show a playful title, added dots, Played, Win %, Daily streak, Max streak, and a horizontal chart of completions at each dot count. The longest bar spans 75% of the screen width. Titles are Dotless Expert (0), Puzzle Pro (1), Sharp Thinker (2), Clever Solver (3), Nicely Done (4), Looking Good (5–6), Keep It Rolling (7–9), Way to Go (10–12), and Good Job (13+).

Played counts attempts from the first piece interaction or added dot. Every completed attempt counts in the chart, including replays; unfinished attempts count as non-wins. Daily streak counts consecutive local calendar days with at least one completed puzzle, and Max streak is the longest such run. Multiple solves in one day count once; the current streak expires after a missed day. Earlier completions lack dates, so daily streaks start when dated results are recorded. Previously stored best results are included once in the chart; earlier completions with no recorded dot count remain marked separately. Results and preferences are stored locally in the browser, not shared between devices.

Completed puzzle IDs and attempt statistics are stored in the browser's local storage for this site. Tabs on the same origin and browser profile update each other; different browsers, private sessions, devices, or site origins do not share that data.

Google Analytics records `puzzle_started` on the first piece interaction or added dot in an attempt, and `puzzle_completed` on each solve (including replays), with an `added_dots` parameter. `second_puzzle_started` records the first attempt at a second distinct puzzle, based on the browser's saved attempt and completion history. Analytics does not receive puzzle or attempt IDs through these events.

Puzzle links use a fragment, for example `https://squaroku.com/#10`, rather than query parameters. The fragment identifies the puzzle; a link without any identifier cannot identify a particular puzzle. Old `?p=`, `?v=` and `?mode=` links are converted to the current normal puzzle. Black Squares remains hidden.

Browse puzzles with the arrows or use New game to find the next unsolved puzzle. Use Share puzzle in the menu at any time; sharing a result also includes its puzzle link.

Run locally: `python3 -m http.server` then open http://localhost:8000

To preview a fresh first visit, open `?first-run=1` on the site. Preview progress is isolated in the current tab, restarting the link resets the preview, and preview activity is excluded from analytics. Regular progress and preferences are unaffected.

Run regression checks: `node --test tests/game.test.js`
