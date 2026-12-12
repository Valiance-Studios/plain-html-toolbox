# plain-html-toolbox

A toolbox of small tools written in plain HTML, CSS, and TypeScript, with no UI framework. The current tool fills the page, and the toolbox button beside its name opens a panel for switching tools, changing the tool's options, and choosing a light or dark theme. The toolbox remembers the last tool used and opens it on the next visit.

## Tools

| Tool       | Path          | What it does                                                                                                                    |
| ---------- | ------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Calculator | `/calculator` | Basic and scientific views that adapt to the screen, with full keyboard support.                                                |
| Notepad    | `/notepad`    | Text notes and sketches that save on the device as you go. Sketches respond to pen pressure and tilt, and export as PNG or SVG. |
| Timer      | `/timer`      | A countdown timer with an alarm, and a stopwatch with laps. Both keep running while you use other tools.                        |

## Getting started

This project uses [Vite+](https://viteplus.dev), which bundles Vite, Vitest, Oxlint, and Oxfmt behind one `vp` command. Install the global `vp` CLI, or use the project's own through `npx vp`.

```sh
npm install
vp dev
```

| Command          | What it does                                                                             |
| ---------------- | ---------------------------------------------------------------------------------------- |
| `vp dev`         | Starts the dev server.                                                                   |
| `vp check`       | Checks formatting (Oxfmt), lint (Oxlint), and types. `vp check --fix` fixes what it can. |
| `vp test run`    | Runs the tests once. `vp test` watches.                                                  |
| `vp build`       | Builds the site to `dist/`. `npm run build` runs `vp check` first.                       |
| `npm run deploy` | Checks, tests, builds, and publishes to Firebase Hosting.                                |

## Live site

The toolbox is hosted at <https://vs-valiance-studios-dev-toolbox.web.app>.

To deploy, install the [Firebase CLI](https://firebase.google.com/docs/cli), run `firebase login` with an account that has access to the Firebase project, and then run `npm run deploy`.

## Third-party services

The weather tool fetches forecasts and place searches from [Open-Meteo](https://open-meteo.com), straight from the browser, with no account or API key. Its free API is for **non-commercial use only**, up to 10,000 calls a day, and its data is licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), so the tool credits it. Commercial use needs one of Open-Meteo's paid plans, or a self-hosted copy of its open-source server. Searches and locations, rounded to about a kilometre, go to Open-Meteo. The device's location, rounded the same way, also goes to [BigDataCloud](https://www.bigdatacloud.com/free-api/free-reverse-geocode-to-city-api)'s free reverse geocoding, which needs no key, to find its name. Nothing else leaves the device.

## Documentation

- [ARCHITECTURE.md](ARCHITECTURE.md) explains how the toolbox and its tools fit together, including the calculator's engine, its layouts, and deliberate behaviour choices.
- [docs/ROADMAP.md](docs/ROADMAP.md) lists tool ideas, what each needs, and the suggested order to build them in.
- [CLAUDE.md](CLAUDE.md) holds the working instructions for this repository, such as commands, code conventions, how to add a tool, and testing steps. [Claude Code](https://claude.com/claude-code) loads it automatically so that each new session works the same way, and it's just as useful for anyone new to the code.

## Calculator keyboard shortcuts

Digits, `.`, `+`, `-`, `*`, `/`, `%`, `=` or `Enter`, `Backspace`, and `Escape` work in every view. `M` switches between the basic and scientific views.

The scientific view adds:

| Key                           | Input                 | Key       | Input         |
| ----------------------------- | --------------------- | --------- | ------------- |
| `(` `)`                       | Parentheses           | `N`       | ln            |
| `^`                           | x<sup>y</sup>         | `L`       | log           |
| `Shift+M`                     | mod                   | `Q`       | x<sup>2</sup> |
| `S` `C` `T`                   | sin, cos, tan         | `R`       | Square root   |
| `Shift+S` `Shift+C` `Shift+T` | Inverse sin, cos, tan | `Shift+R` | Cube root     |
| `D`                           | Degrees or radians    | `P` `E`   | π, e          |

Functions apply to the number on the display, so `9` then `√` gives `3`.

## Notepad keyboard shortcuts

| Key                                | Action                                              |
| ---------------------------------- | --------------------------------------------------- |
| `Ctrl+S` or `⌘S`                   | Export the note: a text file, or a PNG for a sketch |
| `Ctrl+O` or `⌘O`                   | Import a text file as a new note                    |
| `Ctrl+Z` or `⌘Z`                   | Undo, in a sketch                                   |
| `Ctrl+Shift+Z`, `⌘⇧Z`, or `Ctrl+Y` | Redo, in a sketch                                   |

## Timer keyboard shortcuts

| Key     | Action                                         |
| ------- | ---------------------------------------------- |
| `Space` | Start, pause, or resume the timer or stopwatch |
| `R`     | Reset                                          |
| `L`     | Record a lap, in the stopwatch                 |

## License

[MIT](LICENSE)
