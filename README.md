# Squzzler

Fill the 6x6 squzzle with 9 pieces in 3 minutes, or try Black Squares mode with 7 pieces and 8 blocked squares. Plain HTML/CSS/JS, no build step.

Use the menu in the top-left corner to switch modes, start the next puzzle, view statistics, or read the rules. Starting a new game or switching modes during a game discards its progress after confirmation.

The board opens immediately; the timer starts on your first interaction with a piece or a clue hint. New Game keeps the current mode. After every 10 consecutive completed games in one mode, it offers an optional switch before the next game. Playing the other mode resets this count; reminders are stored in this browser.

Play: https://dairemac.github.io/squzzler/

Run locally: `python3 -m http.server` then open http://localhost:8000

Run regression checks: `node --test tests/game.test.js`
