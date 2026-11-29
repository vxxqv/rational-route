# Rational Route

[Accounts, ranked play, and Worker deployment](docs/leaderboard.md)

[Play today's puzzle](https://vxxqv.github.io/rational-route/) · [Play a sample board](https://vxxqv.github.io/rational-route/?practice=example)

[![Tests and site](https://github.com/vxxqv/rational-route/actions/workflows/verify.yml/badge.svg)](https://github.com/vxxqv/rational-route/actions/workflows/verify.yml)

A daily browser puzzle about finding a path across a 4×4 grid. Each tile applies an operation to the current number. Reach Finish at the exact target in eight moves or fewer.

## How to play

1. Start in the upper-left corner. Move to an unused tile directly above, below, left, or right.
2. Apply the tile's operation. If you move from `2` onto `+1/2` and then `×2`, your value becomes `5`.
3. Enter Finish at the target value. Finish counts as a move and leaves the value unchanged.

Use the mouse, touch, or arrow keys with the board focused. Backspace undoes a move. A hint highlights the next correct tile or tells you that your route needs an undo.

Daily boards change at midnight in Dubai. Practice mode creates a new board on demand. Progress and daily streaks are stored in the current browser.

Open **Archive** above the board to see the last seven daily puzzles and your saved progress. Enter an earlier date to open its board.

## Share a puzzle

- Use **Copy puzzle link** to send someone the exact daily or practice board before solving it. A dated daily link opens the same board after the next puzzle goes live.
- After solving, use **Copy result** to share your move count, hint count, and puzzle link. Your route stays private.

If the browser blocks clipboard access, the game selects the link or result so you can copy it manually.

## Run locally

Serve the `site` directory with any static HTTP server. Here is the command for Python 3.

```sh
python -m http.server 8080 --directory site
```

Open `http://localhost:8080/`. The game has no runtime packages or API keys.

Run the tests with Node.js 24.

```sh
node --test
```

The browser check covers opening and sharing archived boards, mobile layout, and resuming hints.

```sh
python -m pip install playwright==1.65.2
python -m playwright install chromium
python tests/browser_check.py
```

The engine stores numbers as reduced `BigInt` fractions. To create a puzzle it enumerates all non-repeating routes from Start to Finish within the move limit, computes each final value, and picks a target reached by exactly one route. The board is seeded by its date or practice code, so anyone opening the same link gets the same puzzle.

## License

[MIT](LICENSE)
