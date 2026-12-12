# Squaroku

Fit nine pieces into the 6×6 board using as few added clue dots as possible. Every Squaroku has exactly one correct answer. There is no timer or points score.

Drag pieces onto the board; tap to rotate clockwise or double-tap to rotate counter-clockwise. A dot must be covered by the matching coloured piece; an outlined circle marks a match and a red cross marks a wrong colour. Use Add dot when stuck; after the first dot, the button shows how many you have added inside a circle and can still be tapped to add another. The limit is 18 dots including the starting clues. Clear returns placed pieces to the tray without removing added dots. A reminder can appear after repeated moves without progress. Until a player has solved 5 puzzles, if they seem stuck while a piece covers its own dot in the wrong place, a tip (once per attempt) explains that a piece can cover its dot and still be in the wrong place.

Choose Beginner, Easy, Medium or Hard from the difficulty selector beside the puzzle controls; the options show their starting dots. Beginner starts with 18 dots and Easy with 14; Medium and Hard start with at least 7 and 5 respectively. Some puzzles require more than the minimum to retain one answer. The same puzzle has the same pieces and answer at every level, with deterministic starting dots. New players start on Easy; the last level selected is remembered. Changing levels during a game asks before discarding the current board.

Beginner uses **Show me** instead of Add dot: it outlines an incorrectly placed or unplaced piece and its four answer squares. The hint does not move pieces, and can be used again. Beginner results report the number of Show me hints instead of claiming a dotless result.

Help never opens by itself. The **?** button at the top opens a six-step animated picture guide: drag pieces onto the board, fill the whole board, match the dots, tap to turn, right dot but wrong place, and Add dot (Show me in Beginner). Swipe, tap Next or the step dots, or use the arrow keys to move through it. The ? pulses for players who have neither opened the guide nor solved a puzzle. In Beginner and Easy it reads “How to play ?” until it is first tapped in that browser session (tab); after that only the ? shows. The full written rules remain under How to play in the menu, along with Colour-blind mode.

The full-screen results show a playful title, added dots, Played, Win %, Daily streak, Max streak, and a horizontal chart of solves at each total dot count (starting plus added dots, up to 18). Shading behind the chart maps each total to the level that starts with that many dots: Hard 5–6, Medium 7–13, Easy 14–17 and Beginner 18, with harder levels darker. The row for the solve just finished is highlighted. Titles are Dotless Expert (0), Puzzle Pro (1), Sharp Thinker (2), Clever Solver (3), Nicely Done (4), Looking Good (5–6), Keep It Rolling (7–9), Way to Go (10–12), and Good Job (13+).

Played counts attempts from the first piece interaction, added dot or Show me hint. Statistics and streaks combine every level, including results from before difficulty levels; completion badges and next-unsolved puzzles are separate for each level. Every completed attempt counts in the chart, including replays; unfinished attempts count as non-wins. Daily streak counts consecutive local calendar days with at least one completed puzzle, and Max streak is the longest such run. Multiple solves in one day count once; the current streak expires after a missed day. Earlier completions lack dates, so daily streaks start when dated results are recorded. Results saved before starting dots were recorded are charted with their level's usual starting dots (5 for results from before difficulty levels), so a few early results may sit a row or more away from their true total. Results from before difficulty levels are marked on the puzzle but not attributed to a level. Previously stored best results are included once in that history; earlier completions with no recorded dot count remain marked separately. Results and preferences are stored locally in the browser, not shared between devices.

Completed puzzle IDs and attempt statistics are stored in the browser's local storage for this site. Tabs on the same origin and browser profile update each other; different browsers, private sessions, devices, or site origins do not share that data.

Google Analytics records `puzzle_started` on the first interaction or hint in an attempt, and `puzzle_completed` on each solve (including replays), with `difficulty`, `added_dots` and `show_me_hints` parameters on completion. `guide_opened` records each opening of the picture guide and `guide_finished` records reaching its last step (at most once per opening), both with `difficulty`. `second_puzzle_started` records the first attempt at a second distinct puzzle number, not a different level of the same puzzle, based on the browser's saved attempt and completion history. Analytics does not receive puzzle or attempt IDs through these events.

Puzzle links include the level and a puzzle-number fragment, for example `https://squaroku.com/?difficulty=easy#10`. Old links without a difficulty open at the player's selected level (Easy by default); old `?p=`, `?v=` and `?mode=` links are converted to the current normal puzzle. Black Squares remains hidden.

Browse puzzles with the arrows or use New game to find the next unsolved puzzle. Use Share puzzle in the menu at any time; sharing a result also includes its puzzle link.

Run locally: `python3 -m http.server` then open http://localhost:8000

When `game.js` changes, update both `GAME_VERSION` in `game.js` and its `game.js?v=` cache buster in `index.html`. After an update, a cached older page that receives newer game code reloads once with the current page.

To preview a fresh first visit, open `?first-run=1` on the site. Preview progress is isolated in the current tab, restarting the link resets the preview, and preview activity is excluded from analytics. Regular progress and preferences are unaffected.

Run regression checks: `node --test tests/game.test.js`
