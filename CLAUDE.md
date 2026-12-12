# CLAUDE.md

Guidance for working in this repository. Read [ARCHITECTURE.md](ARCHITECTURE.md) for how the code fits together, including the behaviour decisions that shouldn't be changed by accident, and keep it accurate when the design changes.

## Commands

The project uses [Vite+](https://viteplus.dev). The global `vp` CLI is installed; `npx vp` runs the project's own.

- `vp dev`: start the dev server.
- `vp check`: check formatting (Oxfmt), lint (Oxlint), and types together. `vp check --fix` formats and fixes what it can.
- `vp test run`: run the tests once. `vp test` starts watch mode, which never exits.
- `vp build`: build to `dist/`. `npm run build` runs `vp check` first.
- `npm run deploy`: check, test, build, and publish to Firebase Hosting. It uses a globally installed Firebase CLI, and it changes the public site, so run it only when asked.

`vp <command>` runs Vite+'s built-in command, and `vpr <script>` runs a `package.json` script of the same name. Run `vp check` and `vp test run` before calling work finished.

## Code conventions

- The UI is plain HTML, CSS, and TypeScript. Don't add a UI framework.
- Use the `modern-web-guidance` skill in `.claude/skills/` before writing HTML, CSS, or browser-side TypeScript, and follow its guides unless this file says otherwise.

### TypeScript imports

Import types with their own `import type` statements, above the other imports and separated from them by one blank line. Don't use inline `type` modifiers. Oxlint enforces the separate statements, and `vp check --fix` splits inline ones out.

Within each block, put multi-line imports first, each followed by a blank line, then the single-line imports with no blank lines between them. Order them by category, such as packages before aliases before relative paths. Place imports by hand: Oxfmt's import sorting is off, because it can't keep multi-line imports above single-line ones.

```ts
import type {Operation} from './operators';
import type {AngleUnit} from './scientificFunctions';

import {OPERATORS} from './operators';
```

Use the path aliases `@lib/*`, `@shell/*`, and `@tools/*` to reach across areas, and relative imports within a tool. Helpers that aren't specific to the shell or a tool, such as `requireElement` and `isOneOf`, go in `lib/`.

### CSS

- Name classes with BEM: `block`, `block__element`, `block--modifier`. Each tool is its own block, named after it.
- Put a tool's rules in `@layer tools` and scope every selector to its block, because a tool's stylesheet stays loaded after switching away from it.
- Write colours as `light-dark()` pairs so both themes are defined together. Reuse the existing custom properties rather than writing new colour values where one fits, so every view keeps the same theme.
- Lay tools out with container queries against `toolbox-stage`, not media queries against the viewport, so the bar's height is accounted for. Media queries are still right for input and preferences, such as `hover`, `pointer`, and `prefers-reduced-motion`.
- Don't add device detection.
- Don't add `user-scalable=no` to the viewport tag. People need to be able to zoom.

### Structure

- Keep the DOM out of `Calculator`. It should stay testable without a browser.
- Prefer adding a table entry over adding a branch. Operators and functions are data, and `CalculatorUI.actions` is a lookup.
- Let non-finite results reach the existing error handling, rather than checking for individual cases.

## Common changes

### Adding a tool

Check [docs/ROADMAP.md](docs/ROADMAP.md) for planned tools and the shell work they need, and update it as tools ship.

1. Create `src/tools/<id>/` with `index.ts` exporting `mount(host, context): MountedTool`, its markup in `<id>.html` (imported with `?raw`), its stylesheet in `<id>.css` (imported by `index.ts`), and a 24 × 24 `icon.svg` that uses `currentColor`.
2. Remove every listener in `destroy()`, including those on `window` and `document`. An `AbortController` shared by all of them makes this one call.
3. Return any settings the panel should show as `options`, built with `choiceOption` from `@tools/choiceOption`.
4. Keep data with `context.store`, never with IndexedDB or `localStorage` directly, so the storage backend stays swappable. Save as the data changes, and start any pending save in `destroy()`, which can't be awaited. Use `context.files` to open and save files.
5. Add the tool to `TOOLS` in `src/tools/registry.ts`, and to the table in `README.md`. Its `id` becomes its URL path and its stored value, so don't change it once published.
6. Add tests next to it that mount its real markup, passing a store over `createMemoryBackend()` from `@shell/testDoubles`.

### Adding a calculator scientific key

1. Add the behaviour to the table in `src/tools/calculator/operators.ts` or `scientificFunctions.ts`. Operators also need a precedence.
2. Add the button to `.calculator__keys--scientific` in `calculator.html`, with a `grid-area`, a `data-type`, a `value`, and a `title` naming its hotkey.
3. Place its `grid-area` in **both** scientific templates in `calculator.css`: the 5 × 4 one beside the basic keys and the 6 × 3 one above them. Both are currently full, so they have to grow or lose a span.
4. Add the hotkey to `SCIENTIFIC_HOTKEYS`, and to the table in `README.md`.
5. Add engine tests and, if it has a hotkey, a UI test.

### Adding a calculator action

Add the method to `Calculator`, an entry to `CalculatorUI.actions`, and a key or hotkey that uses it.

## Testing

- Tests sit next to the code they test, as `*.test.ts`. They import from `vite-plus/test`, not globals.
- UI tests mount the real markup: `calculatorUI.test.ts` mounts `calculator.html`, and `toolboxPanel.test.ts` loads `index.html`. Each `afterEach` calls the tool's `destroy()`, or instances from earlier tests would handle later key presses.
- jsdom has no `matchMedia`, so tests that create a `ColorSchemeController` stub it. It has no IndexedDB, file pickers, `URL.createObjectURL`, modal `<dialog>` methods, popovers, 2D canvas, `ResizeObserver`, Web Audio, or Screen Wake Lock either, so tool tests use `@shell/testDoubles` and stub the rest. `timer.test.ts` passes `TimerUI` a fake `Alarm`, and uses fake timers for the clock and frames. The compass and level tests send orientation readings as plain events, with `orientationEvent` and `stubOrientationEvents` from `@shell/testDoubles`, since jsdom's `DeviceOrientationEvent` can't be given readings. `weather.test.ts` passes `WeatherUI` a fake `fetch` and Geolocation, with responses from `testForecast.ts`, so tests never reach Open-Meteo or BigDataCloud. `notepad.test.ts` stubs `getContext()` with a context that draws nothing, and `sketchPad.test.ts` uses a fake `SketchRenderer`. `indexedDBBackend.test.ts` runs the real backend against `fake-indexeddb`, with a new `IDBFactory` per test.
- jsdom doesn't evaluate media or container queries or calculate layout, so the tests can't catch layout bugs. After changing markup or CSS, run the app in a real browser and press real keys.
  - Playwright isn't a project dependency. Install `playwright-core` in a temporary directory outside the repo and launch it with `channel: 'chrome'`.
  - Check each tool in both themes at 320×568, 393×852, 400×400, 320×300, 852×393, 568×320, 600×581, 768×1024, 820×1180, 1180×820, and 1280×800. For the calculator, check both views, plus both sides of each breakpoint: 540/541px wide, and 629/630px tall, where the stage is 580/581px.
  - Check that the display and keys don't overlap, that keys keep their minimum height, and that there's no sideways scrolling. Look at screenshots too.
  - Check the panel with the keyboard: Tab to the toolbox button, Enter opens it, keys typed in it don't reach the tool, and Esc closes it and returns focus.
  - The weather tool calls Open-Meteo's and BigDataCloud's live APIs in the browser. Give Playwright a made-up location with the `geolocation` permission, never the real one, and keep runs small, since the free API is limited to 10,000 calls a day.
  - Desktop Chrome has no orientation sensor. Check the compass and level by dispatching orientation events with readings from the page, after pressing through the permission card, and check the "not on this device" notice without them.
  - Device emulation doesn't cover notches, Safari's toolbars, iOS pressed-key styling, or real sensors. Say so when reporting, unless they've been checked on a real phone.

## Git

- The default branch is `master`. Create a new branch from an up-to-date `master` before making changes, named `brian/<short-description>`.
- Commit, push, and open PRs only when asked. PR descriptions are short bullet lists.
- PRs are squash merged, so commits from a merged branch don't appear in `master`. If a branch was stacked on one that has since merged, move only its own commits with `git rebase --onto origin/master <last-merged-branch-commit> <branch>`, and check `git diff` shows the same content afterwards.

## Known gaps

These are existing behaviours, left alone so far. Don't fix them as a side effect of other work without mentioning it:

- The calculator sets no `font-family`, so its display uses the browser's default serif font while its keys use the system font. The shell's bar and panel use the system UI font.
- The expression line repeats the primary display while the first number is typed, and stays empty while a new number is typed after a result.
- `lib/error.ts` isn't used yet.
- Two tabs editing the same note at once each save their own version, and the last save wins.
- At the smallest phone sizes (320×568 in the scientific view, and landscape phones about 350px tall or less), the bar leaves too little height for the calculator's minimum key sizes, so its keys scroll under the sticky display.
