# Architecture

A static, single-page toolbox built with plain HTML, CSS, and TypeScript, using Vite+ to build. It has no runtime dependencies, no UI framework, and no backend of its own. The weather tool is the only part that uses the network, fetching forecasts from Open-Meteo, and the name of the device's location from BigDataCloud. A small shell shows one tool at a time, and each tool is a self-contained folder under `src/tools/`. This document describes how the code fits together. For how to work on it, see [CLAUDE.md](CLAUDE.md).

## Overview

```mermaid
flowchart LR
  subgraph page["index.html"]
    bar["Bar<br/>toolbox button, tool name"]
    stage["Stage<br/>size container"]
    panel["Panel &lt;dialog&gt;<br/>tools, options, theme"]
  end

  main["main.ts"] --> toolbox["Toolbox<br/>routing and mounting"]
  main --> panelClass["ToolboxPanel"]
  main --> scheme["ColorSchemeController"]
  main -- "chooses" --> backend["StorageBackend<br/>IndexedDB"]
  toolbox -- "reads" --> registry["tools/registry.ts"]
  registry -. "import() on first use" .-> tool["tools/&lt;tool&gt;/index.ts<br/>mount(host, context)"]
  toolbox -- "mounts into" --> stage
  toolbox -- "ToolContext: store, files" --> tool
  tool -- "ToolStore" --> backend
  toolbox -- "remembers last tool" --> storage[("localStorage")]
  scheme -- "theme override" --> storage
  scheme -- "&lt;meta name=color-scheme&gt;" --> css["toolbox.css<br/>light-dark() tokens"]
  panelClass -- "fills" --> panel
  panelClass -- "options" --> toolbox
  bar -- "command=show-modal" --> panel
```

| File                            | Responsibility                                                                                                                                                                                                                                  |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `index.html`                    | The shell's markup: the bar, the stage, the panel, and `<template>`s the panel fills. An inline script applies a stored theme before first paint.                                                                                               |
| `src/main.ts`                   | Creates the shell's pieces and starts the toolbox.                                                                                                                                                                                              |
| `src/shell/toolbox.ts`          | Chooses the first tool, keeps the URL in step with the tool shown, loads and mounts tools, and remembers the last one.                                                                                                                          |
| `src/shell/toolboxPanel.ts`     | Fills the panel: links to each tool, the current tool's options, and the theme choices.                                                                                                                                                         |
| `src/shell/colorScheme.ts`      | Applies, stores, and syncs the light, dark, or system theme.                                                                                                                                                                                    |
| `src/shell/storage.ts`          | `localStorage` that never throws, and the storage keys for the shell's preferences.                                                                                                                                                             |
| `src/shell/toolStore.ts`        | `ToolStore`, a tool's own records, and `StorageBackend`, the swappable mechanism behind it.                                                                                                                                                     |
| `src/shell/indexedDBBackend.ts` | The `StorageBackend` the toolbox uses: one IndexedDB database.                                                                                                                                                                                  |
| `src/shell/files.ts`            | Opening and saving files the user picks, with the File System Access API or a file input and download link.                                                                                                                                     |
| `src/shell/memoryBackend.ts`    | A `StorageBackend` that keeps records only until the page closes. Tools fall back to it when the device's storage can't be read, and tests use it.                                                                                              |
| `src/shell/notice.ts`           | Cards a tool shows in place of its content: a notice, such as "No compass on this device", or a request for access that asks on a press. The permission screen for sensors, the location, the microphone, and the camera.                       |
| `src/shell/lightDismiss.ts`     | Closes a modal `<dialog>` on a click outside it where `closedby="any"` isn't supported. The panel and the notepad's dialog share it.                                                                                                            |
| `src/shell/testDoubles.ts`      | The in-memory backend and stand-in file access for tests, since jsdom has neither IndexedDB nor file pickers.                                                                                                                                   |
| `src/shell/toolbox.css`         | The cascade layers, theme tokens, and the shell's layout.                                                                                                                                                                                       |
| `src/tools/types.ts`            | The contract between the shell and its tools.                                                                                                                                                                                                   |
| `src/tools/orientationStart.ts` | Starts a tool that reads the orientation sensor: asks for access where needed, and shows a notice where there's no sensor. The compass and the level share it.                                                                                  |
| `src/tools/choiceOption.ts`     | Builds a tool option from a list of choices, passing on only values among them.                                                                                                                                                                 |
| `src/tools/registry.ts`         | Every tool, in panel order. The first is the default.                                                                                                                                                                                           |
| `src/tools/calculator/`         | The calculator. See [The calculator](#the-calculator).                                                                                                                                                                                          |
| `src/tools/notepad/`            | The notepad. See [The notepad](#the-notepad).                                                                                                                                                                                                   |
| `src/tools/timer/`              | The timer and stopwatch. See [The timer](#the-timer).                                                                                                                                                                                           |
| `src/tools/compass/`            | The compass. See [The compass and the level](#the-compass-and-the-level).                                                                                                                                                                       |
| `src/tools/level/`              | The bubble level. See [The compass and the level](#the-compass-and-the-level).                                                                                                                                                                  |
| `src/tools/weather/`            | The weather. See [The weather](#the-weather).                                                                                                                                                                                                   |
| `lib/dom.ts`                    | `requireElement`, which finds an element in the app's own markup or throws, naming the selector.                                                                                                                                                |
| `lib/orientation.ts`            | The orientation sensor: asking for access, listening for readings or deciding there's no sensor, and the geometry the compass and the level share.                                                                                              |
| `lib/guards.ts`                 | `isOneOf`, which checks that a value, such as a stored setting or a radio button's value, is one of a list.                                                                                                                                     |
| `lib/error.ts`                  | `wrapError` helper, reachable through the `@lib/*` path alias. Nothing uses it yet.                                                                                                                                                             |
| `public/`                       | Files copied to the site as they are. `favicon.svg` is the icon's source, and `favicon-32.png` and `apple-touch-icon.png` are renders of it for browsers that need PNG. iOS adds its own rounded corners, so the touch icon has square corners. |
| `.claude/skills/`               | Google Chrome's Modern Web Guidance skill for Claude Code, installed with `npx modern-web-guidance@latest install`. `skills-lock.json` records its version.                                                                                     |

Path aliases: `@shell/*` is `src/shell/*`, `@tools/*` is `src/tools/*`, and `@lib/*` is `lib/*`.

## Tools

A tool is a folder in `src/tools/` with an `index.ts` that exports `mount(host, context)`. The shell passes it an empty element in the stage and a `ToolContext`, and it returns the tool's options and a `destroy()` that removes its listeners. The context holds the tool's `ToolStore` and the shell's file access, so tools never reach for storage or file pickers themselves. Its markup lives in a plain `.html` file, imported as text with `?raw`, and its stylesheet is imported by `index.ts`, so both load with the tool.

```mermaid
sequenceDiagram
  participant User
  participant Panel as ToolboxPanel
  participant Toolbox
  participant Tool as tools/<id>/index.ts
  User->>Panel: Clicks a tool's link
  Panel->>Panel: Closes the dialog
  Note over Toolbox: The Navigation API's navigate event,<br/>intercepted for a tool's path
  Toolbox->>Tool: load() (import() the first time)
  Toolbox->>Toolbox: startViewTransition()
  Toolbox->>Toolbox: destroy() the old tool, empty the stage
  Toolbox->>Tool: mount(host, {store, files})
  Tool-->>Toolbox: {options, destroy}
  Toolbox->>Toolbox: Title, localStorage, listeners
  Toolbox->>User: Focuses the tool's name
```

### Routing

Each tool has its own path, such as `/calculator`, so it can be bookmarked and shared. A visit to any other path, including `/`, opens the tool from the last visit, or the first tool, and rewrites the URL to that tool's path. Firebase Hosting and the Vite dev server answer every path with `index.html`.

Links to tools are ordinary `<a href>`s. Where the Navigation API exists, the toolbox intercepts them, and the back and forward buttons, to switch tools without reloading. Elsewhere they load the page again, which starts on the linked tool, so switching works without that API.

Switching destroys the old tool, so its state resets. A View Transition cross-fades between the two, using snapshots the GPU composites. Focus then moves to the tool's name in the bar, so screen readers announce the change.

### Saving data

Tools keep data on the device through their `ToolStore`, which reads and writes only that tool's records. Behind it is a `StorageBackend`, which `main.ts` chooses and hands to the `Toolbox`. It's IndexedDB for now: one `toolbox` database with one object store, keyed by `[toolId, key]`. Another mechanism, such as SQLite compiled to WebAssembly, can replace it by implementing `StorageBackend`, without changing any tool. Nothing is synced between devices.

```mermaid
flowchart LR
  tool["A tool"] -- "get(key), set(key, value)" --> store["ToolStore<br/>scoped to the tool's id"]
  store -- "get(scope, key), set(scope, key, value)" --> backend["StorageBackend"]
  backend -. "today" .-> idb[("IndexedDB<br/>toolbox database")]
  backend -. "could be" .-> other[("Another mechanism")]
```

The shell's own preferences, the theme and the last tool, stay in `localStorage`. The theme has to be read synchronously, by the inline script in `index.html`, before first paint, and IndexedDB can only be read asynchronously.

Switching tools destroys the old one, and `destroy()` can't be awaited. Tools that hold work save as they go, and start any pending save in `destroy()`: IndexedDB finishes a write once it has started, even after the tool is gone.

### Options

`MountedTool.options` lists a tool's settings as groups of choices, which the panel shows as radio buttons. The panel reads each option's `value()` whenever it opens, so a tool can also change a setting from its own controls. The calculator does both: its view is a panel option and also the `SCI`/`BASIC` key on its display, because real calculators have mode keys of their own.

### Keyboard

Tools may listen for keys on `window`. The shell keeps its own keys away from them:

- The panel stops every `keydown` from leaving it, so typing in it doesn't operate the tool behind it. Esc and Tab still work, because those are the browser's default actions, not listeners.
- The bar stops `Enter` and `Space` from leaving it, so they press its buttons rather than, for example, computing a result.

## The shell

### Layout

`body` is a grid of two rows: the bar, at the height it needs, and the stage, which takes the rest. The stage is a size container named `toolbox-stage`. Tools lay themselves out with container queries against it instead of media queries against the viewport, so they account for the bar without knowing about it. A tool taller than the stage scrolls inside it, and the page itself never scrolls.

### Panel

The panel is a native `<dialog>` opened with `showModal()` through an invoker button (`command="show-modal"`). The browser provides focus containment, Esc and back-gesture closing, the backdrop, and returning focus to the button. `closedby="any"` adds closing by clicking outside, with a small script fallback (`lightDismiss.ts`) for Safari, which doesn't support it yet.

At 541px wide or more, it's a card below the toolbox button. Narrower, it's a sheet from the bottom edge, within reach of a thumb. It fades and slides with `opacity` and `translate`, which the GPU composites, and only fades for people who prefer reduced motion.

### Theme

The theme follows the system unless someone picks Light or Dark in the panel. That choice is stored, and `<meta name="color-scheme">` is set to it, or to `light dark` for the system. The stylesheet maps the `<meta>` to the `color-scheme` property on `:root`, so every `light-dark()` colour, and native controls and scrollbars, follow it. The inline script in `index.html` applies a stored choice before first paint, so the page never flashes the wrong theme. A change in another tab arrives through the `storage` event. `theme-color` is set from the bar's computed colour, so the browser's toolbar matches.

The theme lives in the panel, not the bar. Switching it is a rare, deliberate choice, and the panel has room to show all three options, including what the system setting currently is.

### Styles

Stylesheets use BEM class names (`block__element--modifier`) and cascade layers, declared in `toolbox.css` from lowest to highest priority: `base`, `shell`, and `tools`. Each tool's stylesheet goes in `tools`. Colours are `light-dark()` pairs, so both themes are defined together.

### Browser support

The toolbox targets current browsers ([Baseline](https://web.dev/baseline) newly available): it relies on invoker commands, `light-dark()`, `@starting-style`, container queries, and `@property`. The Navigation API, View Transitions, `closedby`, and anchor positioning are progressive enhancements, as described above and in [The notepad](#the-notepad).

## The calculator

| File                     | Responsibility                                                                                                |
| ------------------------ | ------------------------------------------------------------------------------------------------------------- |
| `calculator.html`        | Every key and the display. Keys declare what they do through `data-type` and `value`.                         |
| `index.ts`               | `mount()`: inserts the markup, creates a `Calculator` and a `CalculatorUI`, and offers the view as an option. |
| `calculatorUIClass.ts`   | Turns clicks and key presses into `Calculator` calls, then renders the result. Owns the current view.         |
| `calculatorClass.ts`     | The engine: entry, pending operations, and evaluation. Never touches the DOM. Owns the angle unit.            |
| `operators.ts`           | Table of two-operand operators: symbol, precedence, associativity, and behaviour.                             |
| `scientificFunctions.ts` | Tables of one-operand functions and constants, plus angle conversion.                                         |
| `calculator.css`         | Theme variables and every layout.                                                                             |
| `icon.svg`               | The calculator's icon in the panel.                                                                           |
| `*.test.ts`              | Vitest unit tests for the engine, and integration tests that mount the real `calculator.html` (jsdom).        |

```mermaid
flowchart LR
  html["calculator.html<br/>keys and display"] -- "clicks" --> ui
  keyboard["Keyboard"] -- "keydown on window" --> ui
  ui["CalculatorUI<br/>input and rendering"] -- "method calls" --> calc["Calculator<br/>expression state"]
  calc -- "looks up" --> ops["operators.ts"]
  calc -- "looks up" --> fns["scientificFunctions.ts"]
  ui -- "text, --display-length,<br/>calculator--scientific" --> css["calculator.css<br/>layouts and theme"]
```

### Input flow

1. A key press reaches `CalculatorUI` in one of two ways. A single delegated click listener on `.calculator` reads the button's `data-type` and `value`. A `keydown` listener on `window` maps the key to the same pair in `mapKeyboardToInput`. Every listener shares an `AbortController`, which `destroy()` aborts.
2. `handleInput` dispatches on the type, and every input ends by calling `updateDisplay`:

| `data-type` | `value`                         | Result                                                                       |
| ----------- | ------------------------------- | ---------------------------------------------------------------------------- |
| `number`    | Digits, `00`, `.`               | `Calculator.appendNumber`                                                    |
| `operator`  | A key of `OPERATORS`            | `Calculator.chooseOperation`                                                 |
| `function`  | A key of `SCIENTIFIC_FUNCTIONS` | `Calculator.applyFunction`                                                   |
| `constant`  | A key of `SCIENTIFIC_CONSTANTS` | `Calculator.enterConstant`                                                   |
| `action`    | A key of `CalculatorUI.actions` | Clear, delete, compute, percent, parentheses, and the view and angle toggles |

Keyboard mapping ignores any key held with Cmd, Ctrl, or Alt, so browser shortcuts keep working. Scientific hotkeys (`SCIENTIFIC_HOTKEYS`) apply only in the scientific view, where they can't intercept ordinary typing.

### The engine

`Calculator` evaluates as keys are pressed, using a variant of the shunting-yard algorithm. It has two main pieces of state:

- `currentOperand`: the string on the primary display. `'Error'` is the error state.
- `pending`: a stack of `{operand, operation}` entries waiting for a right-hand side, plus `'('` markers. Between markers, precedence increases towards the top of the stack.

Choosing an operator resolves every pending operation that binds at least as tightly, and then pushes the new one. Right-associative operators resolve only what binds strictly tighter.

| Keys  | `pending`    | `currentOperand` | Why                                            |
| ----- | ------------ | ---------------- | ---------------------------------------------- |
| `2 +` | `2 +`        | `2`              | Waiting for a right-hand side                  |
| `3 ×` | `2 +`, `3 ×` | `3`              | `×` binds tighter than `+`, so `+` has to wait |
| `4`   | `2 +`, `3 ×` | `4`              | Typing only changes the entry                  |
| `+`   | `14 +`       | `14`             | `+` resolves `3 × 4`, then `2 + 12`            |

`reducePending` does this work and stops at any `'('`. `closeParenthesis` reduces to the nearest marker and removes it, while `compute` reduces and removes markers until the stack is empty.

#### Entry flags

| Flag                | Meaning                                                                                                                                                    |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `shouldResetScreen` | The next digit starts a new number rather than appending.                                                                                                  |
| `isOperandComputed` | The operand was produced by `%`, a function, a constant, or `)`, rather than typed. Typing replaces it, but operators still treat it as a right-hand side. |
| `isEvaluated`       | A result was just produced, so the expression line is empty.                                                                                               |

`hasSecondOperand()` combines the first two. It decides whether a second operator in a row replaces the first, and whether the expression line shows the current operand.

#### Results and errors

- Any non-finite result enters the error state, so operators and functions don't need their own checks for cases such as dividing by zero, `√-1`, or `ln 0`.
- `formatResult` rounds to 12 decimal places to hide floating-point noise. It skips rounding at `1e15` and above, where scaling could overflow, and keeps very small results that would otherwise round to 0.
- Trigonometry snaps results below `1e-12` to 0, so `sin(180°)` is exactly `0` and `tan(90°)` is an error instead of a huge number.
- Pressing `=` again repeats the last operation, using `lastOperation` and `lastOperand`.

### Views and layouts

Which layout appears depends on two independent inputs. Stage size comes from container queries against `toolbox-stage`, with no device detection. The view comes from the `calculator--scientific` class on `.calculator`, set by `CalculatorUI`. Keys are placed by named `grid-area` values in `calculator.html`, so a layout only has to rearrange names.

| Stage                                 | Basic view                         | Scientific view                                                       |
| ------------------------------------- | ---------------------------------- | --------------------------------------------------------------------- |
| 900px or wider and over 580px tall    | 500 × 560 card, scaled, 6 × 4 keys | 900 × 560 card, scaled, 5 × 4 scientific keys beside 6 × 4 basic keys |
| 541–899px wide and over 580px tall    | 500 × 560 card, scaled, 6 × 4 keys | 500 × 670 card, scaled, 6 × 3 scientific keys above 6 × 4 basic keys  |
| 541px or wider and 580px tall or less | Fills the stage, 6 × 4 keys        | Fills the stage, 5 × 4 scientific keys beside 6 × 4 basic keys        |
| 540px wide or less                    | Fills the stage, 4 × 6 keys        | Fills the stage, 6 × 3 scientific keys above 4 × 6 basic keys         |

The stage is the viewport minus the 49px bar, so the height thresholds fall at a 629/630px tall viewport.

`.calculator` fills the stage and centres `.calculator__card` both ways with auto margins, which fall to zero if the card is taller than the stage, so its top stays reachable by scrolling.

Cards scale with the stage through `--unit`, the size of one design pixel. `--card-width` and `--card-height` give the card's proportions, and `--unit` grows it to 90% of the stage in whichever direction runs out first, between 1px and 2px. Card sizes are multiples of `--unit`, so keys, text, and spacing keep their proportions. The compact layouts fix it at 1px. `--unit` is registered with `@property` as a `<length>`, so it resolves on `.calculator`. Otherwise its `cqw` and `cqh` would be re-evaluated wherever it's used, and inside the display, which is its own container, they'd measure the display.

The compact layouts that fill the stage share these behaviours:

- **Minimum heights:** key rows use `minmax(var(--key-min-height), 1fr)`. Below that height the stage scrolls rather than squashing the keys.
- **Sticky display:** the display stays pinned while the keys scroll.
- **Sharing spare height:** in portrait, the display and keys each start at the height they need and share what's left, so the display gives up its spare height before the stage scrolls.
- **Safe areas:** side and bottom padding respects device notches and home bars through `env(safe-area-inset-*)`. The bar handles the top.

#### Display text

`CalculatorUI` publishes each display line's character count as `--display-length`. The stylesheet uses it with container query units to shrink text that wouldn't fit on one line, so no measuring is needed. The left padding of `.calculator__display` keeps text clear of the view toggle.

#### Theme

Colours are `light-dark()` custom properties on `.calculator`, so they follow the toolbox's theme. Layout sizes are custom properties there too, where the view's modifier class can change them, and the container queries override them. `--color-key-standard-active` is stronger on touch screens, where there's no hover state to contrast a press with.

### Behaviour decisions

These are deliberate choices, not oversights:

- **Standard math order applies in both views**, so an expression gives the same answer in each.
- **`%` means percent.** After `+` or `-` it's relative to the operand before it, so `200 + 10 % =` gives `220`. After `×` or `÷` it's a plain fraction. Remainder is the separate `mod` key.
- **`mod` keeps the sign of the first operand**, like JavaScript's `%`, so `-7 mod 3` is `-1`.
- **Functions apply to the number on the display**, like `%` and `+/-`, so `9` then `√` gives `3`. The expression line shows the result, not the function.
- **A value directly before `(` multiplies the group**, so `2(3 + 4)` is `14`.
- **`DEL` only edits a typed number.** It can't remove an opened parenthesis, which `AC` clears or `=` closes.
- **The view isn't remembered** and resets to basic on reload or when switching tools. The angle unit survives `AC` and also resets.

## The notepad

The notepad keeps any number of notes, each either **text** or a **sketch**. The **Notes** popover lists them and holds New text note, New sketch, Import, and Delete. The **Text**/**Sketch** switch changes the open note's type.

| File                  | Responsibility                                                                                                                                     |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `notepad.html`        | The action row with its two popovers, the type switch, the `<textarea>`, the sketch pad and its tools, the dialog, and the list item `<template>`. |
| `index.ts`            | `mount()`: inserts the markup, creates a `NotepadUI`, and offers the font as an option.                                                            |
| `notepadUIClass.ts`   | `NotepadUI`, which ties the rest together: showing the open note, saving, the popovers, switching type, importing, exporting, and the shortcuts.   |
| `notes.ts`            | The note model and `NoteLibrary`, which loads, creates, opens, updates, converts, and deletes notes in the tool's store. No DOM.                   |
| `noteList.ts`         | Fills the notes list from its `<template>`.                                                                                                        |
| `confirmDialog.ts`    | `ConfirmDialog`: one modal `<dialog>` that asks a question with any set of buttons and resolves with the one chosen.                               |
| `sketch/strokes.ts`   | Strokes and their geometry: widths from pressure and tilt, smoothing, eraser hit testing, bounds, and SVG export. No DOM.                          |
| `sketch/sketchPad.ts` | `SketchPad`: pointer input, palm rejection, the eraser, undo and redo, and resizing. It draws only through `SketchRenderer`.                       |
| `sketch/renderer.ts`  | `SketchRenderer`, and the 2D canvas renderer behind it. Also PNG export.                                                                           |
| `notepad.css`         | Its layout, which fills the stage, the popovers, the sketch tools, and the ink colours.                                                            |

### Notes and storage

Each note is its own record, `note:<id>`, so saving one doesn't rewrite the others. `notes` is the list the popover shows, with each note's id, type, title, and time, so the list never reads every note. `current` is the open note's id, and `font` is `sans` or `mono`. The first version of the notepad kept a single `text` record. It becomes the first note on the next visit and is then deleted.

`NoteLibrary` applies changes in memory at once, so the list is current as soon as something changes, and writes them to the store one after another, in the order they were made, so a slow write can't land after a later one. There's always at least one note: deleting the last one starts an empty text note.

- **Loading:** the notepad is read-only until its notes have loaded, so typing can't be overwritten by them. If the store can't be read, it works from an in-memory store for the visit, so it can't overwrite notes it couldn't read, and the status line says to export instead.
- **Saving:** after a 400ms pause in typing or drawing, and at once when opening another note, when the tool is destroyed, when the page is hidden, and when the page is left. A failed save shows in the status line and is retried on the next save.
- **Switching type:** an empty note just switches. Otherwise a dialog warns that its content will be lost, and offers Cancel, Switch and discard, or a new note of the other type, which keeps the original.
- **Importing** opens a text file as a new note, so nothing is replaced and nothing needs confirming.
- **Exporting:** a text note saves `<title>.txt`. A sketch exports from the Export popover as a PNG, cropped to its strokes at the screen's pixel ratio, or as an SVG, both on the sketch's background in the current theme's colours. An empty sketch has nothing to export, and the status line says so. Where the File System Access API exists, its pickers choose the file. Elsewhere, a file input imports and a download exports.
- **Shortcuts:** `Ctrl+S` or `⌘S` exports (as PNG for a sketch), and `Ctrl+O` or `⌘O` imports, in place of the browser's save and open, which aren't useful in a tool. In a sketch, `Ctrl+Z` or `⌘Z` undoes, and `Ctrl+Shift+Z`, `⌘⇧Z`, or `Ctrl+Y` redoes. Shortcuts do nothing while the dialog is open.
- **The status line** is a `role="status"` live region. It changes only for imports, exports, deletions, and problems, never on each save, so screen readers aren't interrupted while typing or drawing.

Notes are shared by every tab. Two tabs editing the same note at once each save their own version, and the last save wins.

### Sketches

```mermaid
flowchart LR
  pointer["Pointer Events<br/>coalesced and predicted"] --> pad["SketchPad<br/>palm rejection, eraser,<br/>undo and redo"]
  pad -- "strokes" --> ui["NotepadUI"]
  ui -- "update(strokes)" --> library["NoteLibrary"]
  pad -- "drawAll, drawFinished, drawLive" --> renderer["SketchRenderer"]
  renderer -. "today" .-> canvas["2D canvas<br/>finished layer + live layer"]
  renderer -. "could be" .-> gpu["WebGPU"]
  swatches["Swatches<br/>light-dark() ink colours"] -- "palette" --> pad
```

- **Strokes** are a colour name and flat `x, y, width` triples, in CSS pixels from the sketch's top left. A pen's width follows its pressure and widens as it tilts. Mice and fingers draw at the base width.
- **Low latency:** every sample between frames counts (`getCoalescedEvents()`), the line is drawn slightly ahead of the pen where the browser predicts (`getPredictedEvents()`), and each frame redraws only the stroke being drawn, on a separate canvas. Finished strokes go on the canvas beneath. The live canvas doesn't use a `desynchronized` context: Chrome on Windows shows one as an opaque overlay, which blacked out the sketch.
- **Palm rejection:** once a pen has drawn, touches are ignored, so a hand resting on the screen doesn't draw. A pen coming down while a touch draws takes over, and what the touch drew or erased is dropped. One pointer draws at a time.
- **Browser gestures:** the canvas has `touch-action: none`, so drawing doesn't scroll or zoom the page, and its `touchstart` and `touchmove` are cancelled, so iPadOS's other gestures can't cancel a stroke or take a quick second stroke as a double tap. While a sketch is open, the notepad and the toolbox's bar can't be selected, and pressing and holding doesn't open the callout menu.
- **The eraser** removes whole strokes it touches. A sweep is one undo step. Undo and redo keep snapshots of the stroke list, which share the strokes, since strokes never change once drawn. Opening another note forgets the history.
- **Colours** are stored as names (`ink`, `red`, `blue`, `green`), not values. The swatches' `light-dark()` colours give each name its value, so a sketch redraws in the other theme's colours when the theme changes, whether through the system or the panel.
- **Renderer:** `SketchPad` draws only through `SketchRenderer`, so a WebGPU renderer could replace the 2D canvas one without changing it. The sketch pad is created the first time a sketch is shown, so text notes never need a canvas.

### Popovers and the dialog

The Notes and Export buttons open `popover` menus through invoker commands (`command="toggle-popover"`). They're plain button groups, not ARIA menus, so Tab moves through them and Esc closes them. Where anchor positioning is supported, they sit under their button and flip to stay on screen. Elsewhere, they're sheets from the bottom edge. The notes list is built in `beforetoggle`, after saving the open note, so its titles and times are current.

One `<dialog>` asks every question. Its first button, the safe choice, has focus when it opens, and closing it any other way counts as cancelling.

## The timer

The timer has two modes, **Timer**, a countdown, and **Stopwatch**. They're independent, so both can run at once, and the mode only chooses which one shows. The mode is a panel option and a switch in the tool.

| File              | Responsibility                                                                                                         |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `timer.html`      | The mode switch, the countdown's dial, duration fields, and presets, the stopwatch's readout and laps, and the status. |
| `index.ts`        | `mount()`: inserts the markup, creates a `TimerUI`, and offers the mode as an option.                                  |
| `timerUIClass.ts` | `TimerUI`: presses and keys, rendering each frame while a clock runs, saving, the alarm, and the wake lock.            |
| `clocks.ts`       | `Stopwatch` and `Countdown`, and checking saved state. No DOM.                                                         |
| `format.ts`       | Durations as a clock shows them, with `Intl.DurationFormat`.                                                           |
| `alarm.ts`        | The alarm, scheduled on the Web Audio clock.                                                                           |
| `wakeLock.ts`     | `ScreenWakeLock`, which keeps the screen on while a clock runs.                                                        |
| `timer.css`       | Its layouts and the dial's ring.                                                                                       |

```mermaid
flowchart LR
  input["Presses, fields, keys"] --> ui["TimerUI"]
  ui -- "start, pause, edit, lap" --> clocks["Countdown<br/>built on Stopwatch"]
  clocks -- "state: timestamps" --> store["ToolStore"]
  ui -- "set(delay) on Start" --> alarm["Alarm<br/>Web Audio clock"]
  ui -- "hold while running" --> lock["ScreenWakeLock"]
  ui -- "each frame while running" --> view["Display, ring, laps"]
```

### Keeping time

- **Timestamps, not ticks.** A clock's state is when its current run started and the time from earlier runs, so the time is right however rarely it's read, including after the page was in the background. Frames redraw it only while a clock runs and the page is visible. The timestamps are epoch time (`Date.now()`), so they survive a reload.
- **Saved as it changes.** Each start, pause, edit, lap, and reset saves the clock to the tool's store, so a running timer or stopwatch carries on after switching tools or reloading, and a countdown that ended meanwhile shows as finished without ringing again.
- **The alarm is scheduled when the countdown starts**, on the audio clock, rather than started when the countdown ends. Browsers slow timers in background pages, but the audio clock keeps time. Destroying the tool closes the audio, so the alarm sounds only while the timer is open. Browsers only let audio start after a press, so a countdown restored on a fresh page load can't ring until the page has been pressed. Phones that can vibrate also buzz when the countdown is first seen to have finished.
- **The screen stays on** while either clock runs, through the Screen Wake Lock API where it exists. The browser drops the lock when the page is hidden, so it's requested again when the page is shown.

### Behaviour decisions

- **The fields are editable whenever the countdown isn't running.** Idle, they set the duration. The ring is laid over them, and its mask paints it above them, so it takes no pointer events, or its see-through centre would catch the taps meant for the fields. Paused, they show and set the time left, and the ring shows it against the duration the countdown was started with, so adding time fills the ring back up and removing time shrinks it. A time longer than that duration starts a new countdown of that length, with a full ring. Every edit is measured against the started duration rather than the edit before it, so typing through an empty field or a larger number on the way doesn't change the result.
- **Presets work whenever the countdown isn't running**, the same as typing that time. A finished countdown is reset first.
- **A finished countdown shows `00:00` blinking**, or steady for people who prefer reduced motion, until it's reset, restarted, or given a preset.
- **The stopwatch's second button is Lap while running and Reset while paused**, as on a real stopwatch. `R` resets in either state.
- **Laps show newest first**, with each lap's own time and the total at that lap.

## The compass and the level

Both read the device's orientation sensor, through `lib/orientation.ts`, and start through `startOrientation` in `src/tools/orientationStart.ts`:

```mermaid
flowchart TD
  mount["mount()"] --> events{"Orientation<br/>events?"}
  events -- "no" --> unavailable["Notice: not on this device"]
  events -- "yes" --> needs{"Needs a press<br/>to ask?"}
  needs -- "yes: Safari on iOS,<br/>recent Chrome" --> ask["Permission card<br/>explains, then asks"]
  ask -- "granted" --> watch
  ask -- "refused" --> ask
  needs -- "no" --> watch["watchOrientation()"]
  watch -- "useful reading" --> render["Draw once per frame"]
  watch -- "none in 1.5s" --> unavailable
```

- **Readings** are the standard `alpha`, `beta`, and `gamma` angles. Desktop browsers send none, or one of all `null`s, so a tool that gets no useful reading within 1.5 seconds shows a notice instead.
- **Permission:** where the browser has `DeviceOrientationEvent.requestPermission()`, it only asks during a press, so the tool first shows a card from `src/shell/notice.ts` that says why it wants access, with a button that asks. A refusal says how to allow access, and keeps the button.
- **Drawing:** readings can arrive faster than frames, so each tool keeps the latest and draws once per frame. The dial turns and the bubble moves with CSS `rotate` and `translate`, which the GPU composites.
- **Screen rotation:** readings are in the device's axes, so they're turned by `screen.orientation.angle` into the screen's, which differ in landscape.

### The compass

| File                | Responsibility                                                                  |
| ------------------- | ------------------------------------------------------------------------------- |
| `compass.html`      | The dial, its fixed pointer, the readout, and where a notice goes.              |
| `compassUIClass.ts` | `CompassUI`: draws the dial's ticks and labels, and turns it with each reading. |
| `heading.ts`        | Headings from readings, compass points, and `HeadingSmoother`. No DOM.          |

- **The heading** is Safari's own `webkitCompassHeading` where it exists. Otherwise it comes from `deviceorientationabsolute`, Chrome's readings relative to north, as `360 - alpha`, which is the direction the top of the device points along the ground, however it's tilted. Plain `deviceorientation` readings that aren't relative to north are ignored.
- **It's magnetic north**, which is what both sources give, and the readout says so.
- **Tilted beyond 65°** from flat, the top of the device points too far up or down to give a heading, so the dial holds still and asks for the device to be held flat. Safari's accuracy, where it's poor, asks for a figure eight to calibrate.
- **Smoothing** averages headings as directions, so 359° and 1° average to 0°. The dial's rotation keeps counting past 360°, so it always turns the short way round.

### The level

| File              | Responsibility                                                                        |
| ----------------- | ------------------------------------------------------------------------------------- |
| `level.html`      | The round and straight vials, the readout, the zero buttons, and where a notice goes. |
| `levelUIClass.ts` | `LevelUI`: moves the bubble with each reading, and keeps the zero.                    |
| `tilt.ts`         | `LevelMeter`, which turns readings into tilt, and zeroing. No DOM.                    |

- **Which way is up** comes from `beta` and `gamma` as a vector in the device's axes (`upVector`), smoothed, and turned into the screen's. The vector has no gimbal problems near upright, where the angles themselves jump.
- **Two levels in one.** Lying within 45° of flat, it's a round surface level, showing tilt across each axis and in total. Stood up beyond 55°, it's a straight edge level along the edge nearest the ground. Between the two it keeps whichever it was, so it doesn't flicker at the boundary.
- **The bubble floats to the higher side** and reaches the end of its vial at 10°. Within 0.5° counts as level, and turns the vial and readout green.
- **Set zero** makes the current position read as level, for a phone that rocks on its camera, or to compare one surface with another. The surface and edge levels each have their own zero. It's kept in the tool's store, and **Clear zero** removes it.

## The weather

The weather shows the forecast for the device's location or a place found by name, from [Open-Meteo](https://open-meteo.com), which needs no account or key and allows requests from any site. Its free API is for non-commercial use, and its data needs crediting, which the footer does. Open-Meteo only finds places by name, so the device's location is named by [BigDataCloud](https://www.bigdatacloud.com/free-api/free-reverse-geocode-to-city-api)'s free client-side reverse geocoding, which also needs no key. The footer credits it too.

Everything is in one column, at most 40rem wide: the place button, then now (the icon, temperature, condition, and the day's range, stacked and centred, then six details), the next 24 hours, the next 7 days, and the footer.

| File                | Responsibility                                                                                                             |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `weather.html`      | The place button and its popover, the welcome, the forecast, the footer, the list item `<template>`s, and the icon sprite. |
| `index.ts`          | `mount()`: inserts the markup, creates a `WeatherUI`, and offers the units as an option.                                   |
| `weatherUIClass.ts` | `WeatherUI`: choosing places, fetching and keeping forecasts, and rendering them.                                          |
| `openMeteo.ts`      | Open-Meteo's URLs, fetching, and checking its responses into the tool's types. No DOM.                                     |
| `bigDataCloud.ts`   | Naming coordinates through BigDataCloud, with the same fetching as Open-Meteo. No DOM.                                     |
| `conditions.ts`     | Weather codes as words and icons, units, and the place's local times. No DOM.                                              |
| `places.ts`         | Saved places, and the device's location through the Geolocation API.                                                       |
| `testForecast.ts`   | Sample Open-Meteo and BigDataCloud responses for the tests.                                                                |
| `weather.css`       | Its column, the popover, and the week's temperature bars.                                                                  |

```mermaid
flowchart LR
  ui["WeatherUI"] -- "search" --> geocoding["Open-Meteo<br/>geocoding API"]
  ui -- "Use my location" --> geo["Geolocation API"]
  geo -- "rounded coordinates" --> ui
  ui -- "rounded coordinates" --> reverse["BigDataCloud<br/>reverse geocoding"]
  reverse -- "city, region, country" --> ui
  ui -- "coordinates" --> forecastApi["Open-Meteo<br/>forecast API"]
  forecastApi -- "JSON" --> parse["parseForecast"]
  parse --> render["Now, 24 hours, 7 days"]
  ui -- "places, current, units,<br/>last forecast" --> store["ToolStore"]
```

- **Privacy:** nothing is fetched until a place is chosen. The welcome and the popover say that searches and the location go to Open-Meteo, and the location to BigDataCloud, before the browser asks for the location. Coordinates are rounded to two decimal places, about a kilometre, before they're kept or sent. "My location" is found again only when chosen again, so the browser asks no more often than needed.
- **Fetching:** each request can be cancelled, so choosing another place mid-request drops the old one, and times out after 15 seconds. Any failure, including a response that isn't the expected shape, shows in the status line.
- **Keeping the forecast:** the last forecast is stored as Open-Meteo sent it, with when it was fetched, and checked by the same parser when it's read back. It shows at once on the next visit, even offline. It's fetched again when it's 15 minutes old, on opening the tool or returning to the page, or with the refresh button. If that fails, the status line says how old the shown forecast is.
- **Units** are metric from Open-Meteo, and converted for display, so switching between °C and km/h and °F and mph is instant and needs no new request. The default is imperial where the reader's locale is in the US, Liberia, or Myanmar, and metric elsewhere.
- **Times** are the place's own wall-clock times, which Open-Meteo sends without an offset. They're formatted as UTC from a `Date` built from their fields, so they show the place's time wherever the reader is.
- **Places** are saved newest first, up to 12, each with Open-Meteo's id, and can be forgotten from the popover.
- **Naming the location:** the forecast is fetched first, then the location is named, so a slow or failed lookup never holds up the weather. Until it's named, or if it can't be, such as at sea or offline, it's called "My location". The name is saved with the place, and a saved location still called "My location" is named again when the tool opens. A lookup is dropped if the location is chosen again or forgotten meanwhile.

## Deployment

The site is static files on Firebase Hosting, with no Firebase SDK, Authentication, or database in the app. `npm run deploy` runs from a developer's machine using their own Firebase login, so no credentials are stored in the repository.

```mermaid
flowchart LR
  source["Source"] -- "npm run deploy:<br/>check, test, build" --> dist["dist/"]
  dist -- "firebase deploy --only hosting" --> site["vs-valiance-studios-dev-toolbox<br/>site"]
  project["vs-valiance-studios-dev<br/>project"] -. "hosts this and other sites" .-> site
  site -- "HTTPS" --> visitors["Public visitors"]
```

The project hosts other sites too, so `hosting.site` in `firebase.json` must stay set. Without it, a deploy targets the project's default site. `.firebaserc` selects the project. `firebase.json` rewrites every path to `index.html`, so each tool's path loads the toolbox. Pages are served `no-cache`, so a browser checks for a new deploy on every visit rather than keeping the old page for Firebase's default hour. Only `assets/`, whose file names change with their content, is cached for a year, as `immutable`. A later header rule overrides an earlier one, so the `assets/` rule comes after the catch-all.

The previous calculator-only site, `vs-valiance-studios-dev-calculator`, has been deleted. Firebase never reissues a deleted site ID, so its old links stay dead.
