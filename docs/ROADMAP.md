# Tool roadmap

Tools that could join the toolbox, what each needs, and the order to build them in. Nothing here is decided until it's built. Update this file as tools ship or plans change, and move shipped tools into the table in [README.md](../README.md).

Each tool follows "Adding a tool" in [CLAUDE.md](../CLAUDE.md), and gets its own branch.

## Suggested order

1. ~~**Notepad.**~~ Shipped, along with the shared storage and file access that later tools reuse.
2. ~~**Doodlepad.**~~ Shipped as the notepad's sketch notes, rendered on a 2D canvas for now. A WebGPU renderer is still to do.
3. **Timer and stopwatch.** Quick to build, and used every day.
4. **Compass and bubble level.** Built together, sharing the sensor and permission code.

After those, pick from the other ideas below by interest.

## Requested tools

### Doodlepad

Shipped as **sketch notes** in the notepad rather than as a separate tool, so drawings and text share one list, one store, and one place to export from. See "Sketches" in [ARCHITECTURE.md](../ARCHITECTURE.md). What's left:

- **WebGPU rendering.** A `SketchRenderer` that uses WebGPU, falling back to the 2D canvas one. `SketchPad` only knows the interface, so it can be added without changing it.
- **Testing on a real iPad with an Apple Pencil**, which device emulation can't cover: pressure, tilt, palm rejection, and latency.
- **How it differs from the whiteboard site** (`vs-valiance-studios-dev-whiteboard`): sketch notes are quick, private, and on the device, with no sharing or collaboration.

### Calendar

- Month and week grids, with dates handled by `Temporal` and formatted with `Intl`.
- Events stored on the device.
- Medium effort. Syncing with Google Calendar would need a backend and sign-in, so leave it out unless that becomes a goal.

### Compass

- Heading from the phone's orientation sensor: `deviceorientationabsolute` on Android, and `webkitCompassHeading` on iOS.
- iOS only grants sensor access after a tap, through `DeviceOrientationEvent.requestPermission()`, which needs the shared permission screen in [Shell work](#shell-work).
- Laptops and desktops have no compass, so it needs a clear "not available on this device" state.
- The dial rotates with CSS transforms, which the GPU composites.

## Other ideas

| Tool                               | What it needs                                                                                                                    | Effort and limits                                                                            |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| **Timer, stopwatch, and Pomodoro** | Accurate timing from timestamps, not counted ticks. Wake Lock to keep the screen on, and a sound or notification when time's up. | Easy. Used a lot.                                                                            |
| **Unit converter**                 | Length, weight, temperature, volume, and cooking measures. Currency would need an exchange rate source.                          | Easy to medium. Can reuse the calculator's engine for typed expressions.                     |
| **Bubble level**                   | The same orientation sensor and permission code as the compass. The bubble moves with CSS transforms.                            | Easy once the compass exists. Phones only.                                                   |
| **Metronome**                      | Web Audio, with sounds scheduled ahead on the audio clock so the beat stays steady.                                              | Easy to medium.                                                                              |
| **Tuner**                          | Web Audio and the microphone, with pitch detection.                                                                              | Medium. Needs the shared permission screen.                                                  |
| **Colour picker**                  | Colour inputs, conversion between formats (hex, RGB, HSL, OKLCH), and contrast ratios. `EyeDropper` picks from the screen.       | Easy. The screen eyedropper only works in Chrome and Edge.                                   |
| **QR code generator and scanner**  | A QR encoder. Scanning needs the camera, and `BarcodeDetector` or a decoding library.                                            | Generating is easy and works everywhere. Scanning needs a library outside Chrome on Android. |
| **Dice roller and random picker**  | `crypto.getRandomValues()`.                                                                                                      | Easy.                                                                                        |
| **Tally counter**                  | Large touch targets, and a saved count.                                                                                          | Easy.                                                                                        |
| **Password generator**             | `crypto.getRandomValues()`, and the async clipboard API to copy.                                                                 | Easy.                                                                                        |
| **World clock**                    | `Temporal` and `Intl` time zones.                                                                                                | Easy.                                                                                        |
| **Developer tools**                | JSON formatter, Base64 and URL encoding, a regex tester.                                                                         | Easy each. Useful to developers, less so to a general audience.                              |

## Shell work

Changes the shell will need as these tools arrive. Do each with the first tool that needs it.

- ~~**Shared storage.**~~ Done with the notepad: each tool gets a `ToolStore` in its mount context, backed by a swappable `StorageBackend`, which is IndexedDB for now. See "Saving data" in [ARCHITECTURE.md](../ARCHITECTURE.md).
- ~~**Saving before a switch.**~~ Decided with the notepad: `destroy()` stays synchronous. Tools save as they go and start any pending save in `destroy()`, which IndexedDB finishes after the tool is gone.
- **SQLite storage, for comparison.** A second `StorageBackend` using SQLite compiled to WebAssembly (`@sqlite.org/sqlite-wasm`, stored in the Origin Private File System from a worker), and a setting in the panel to switch between it and IndexedDB. Mostly for the experience of comparing them: it adds the toolbox's first runtime dependency and about 1 MB of WebAssembly, and switching needs a decision about moving existing data across.
- **Permission screen.** A shared "tap to enable" state for tools that use sensors, the microphone, or the camera, since browsers only ask for permission after a tap. Needed by the compass.
- **Offline and installable.** A web app manifest and a service worker, so the toolbox can be installed and used offline. Worth doing once the notepad and doodlepad keep data on the device.
