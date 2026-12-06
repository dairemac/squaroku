# Squzzler

Fill the 6x6 squzzle with 9 pieces. Start with 1,000 points; after 20 seconds they drain slowly, stopping at 500 after 3 minutes. There is no time limit and no losing. Extra clue dots cost points immediately, most for the first: 150, 80, 50, 30, then 10 each, up to 18 dots in total including the starting ones. Finishing always scores at least 100. Plain HTML/CSS/JS, no build step.

New puzzles vary the mix of four-square pieces. Consecutive puzzles use different mixes. Each has a numbered, shareable link: the same link always opens the same pieces, board and clues. Older links remain playable unchanged; use New Game to enter the latest series.

Use the arrows beside the puzzle number to browse and replay puzzles in the current series. A Completed label shows puzzles you have solved, and a fresh visit opens the first unsolved puzzle in the latest series for that mode. New Game skips completed puzzle numbers. Progress is kept separately for each puzzle series, so completed older puzzles are still marked on their original links. Solved history stores only puzzle identifiers locally in the current browser and is not shared across browsers or devices. Games completed before puzzle-by-puzzle tracking began cannot be marked automatically because their puzzle numbers were not saved.

Use the menu in the top-left corner to start the next puzzle or view statistics. Press the ? button beside the colour-blind toggle to open How to play. Starting a new game during a game discards its progress after confirmation.

Beside the score are two round buttons: ↺ sends every placed piece back to the tray (the timer keeps running and dots are kept), and the green dot button adds a clue dot, showing what the next dot costs. It greys out at 18 dots. A new dot shimmers briefly to help you spot it.

Clues show a green circle when covered by the matching piece and a steady red cross when covered by the wrong piece. A green circle confirms only the dot, not the whole piece's position. Tap a piece to rotate clockwise or double-tap to rotate counter-clockwise. A reminder pauses the game after touching five different pieces without rotating; its "Don't show again" choice is saved in this browser.

On touch devices, pinch to zoom and drag an empty area to pan; drag a piece with one finger to move it.

The board opens immediately; the time bar starts on your first interaction with a piece or a clue hint and shows remaining time, independent of dot penalties. Best scores are recorded separately from legacy best times.

Play: https://dairemac.github.io/squzzler/

Run locally: `python3 -m http.server` then open http://localhost:8000

Run regression checks: `node --test tests/game.test.js`

Average score is rounded to the nearest point, and includes losses from before the no-time-limit change as zero. It covers games completed since average-score tracking was introduced; older games are excluded because their score totals were not stored.

Black Squares mode (7 pieces, 8 blocked squares) is hidden for now; its code remains and returns by setting `blackSquares: true` in `puzzle.js`. Until then, `?mode=blocked` links open the normal puzzle with the same number.
