# Star Chart

Star picture puzzles under a night sky. The numbers on each row and column tell you how many stars sit together. Light the right ones and a constellation comes to life, with its own little legend.

![Star Chart](docs/screenshot.png)

## How to play

- "3 1" means a run of 3 stars, then at least one gap, then 1 star, in that order.
- Tap a square to light a star. Drag along a row or column to light lots at once.
- Switch to **✕ Gap** (or right-click) to mark squares you know are empty.
- **Hint** fixes a wrong star first, then lights a missing one.
- 5 practice charts at 5×5, then 25 charts at 10×10. Solve with no hints for 3 stars.
- Gold squares are guide stars. A few charts need one or two so they can always be solved by logic, with no guessing.
- Pause with the button, P or Esc. The game also pauses when you switch away. Your progress on a chart is saved.

## How it's made

- TypeScript, HTML and CSS, built with [Vite](https://vite.dev). No libraries.
- `src/solver.ts` is a line-by-line logic solver. It checks every chart and picks the fewest guide stars needed. Run `npm run check` to see the report.
- Sounds are made in code with the Web Audio API, on a pentatonic scale. Times and stars are saved with `localStorage`.
- Made with AI (Claude) for [Tinkerbin](https://tinkerbin.co.uk).

## Licence

MIT
