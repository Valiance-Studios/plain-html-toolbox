import type {SketchRenderer} from './renderer';
import type {InkColor, Palette, Stroke} from './strokes';

import {INK_COLORS, isInkColor, pointWidth, POINT_SIZE, strokeHits} from './strokes';

export const SKETCH_TOOLS = ['pen', 'eraser'] as const;
export type SketchTool = (typeof SKETCH_TOOLS)[number];

export interface SketchPadElements {
  /**
   * Holds the canvases. Its size is the sketch's size.
   */
  surface: HTMLElement;

  /**
   * The top canvas, which receives pointer events.
   */
  input: HTMLElement;

  /**
   * Swatches whose `color` is each ink's colour, named by `data-color`, so the stylesheet defines the palette.
   */
  swatches: readonly HTMLElement[];
}

const ERASER_RADIUS = 10;

/**
 * Samples closer together than this add nothing visible, only storage.
 */
const MIN_POINT_DISTANCE = 0.75;

/**
 * Drawing with a pen, a finger, or a mouse, through Pointer Events.
 *
 * - Every sample between frames counts (`getCoalescedEvents()`), and the line is drawn slightly ahead of the pen
 *   (`getPredictedEvents()`) where the browser predicts, so it keeps up with fast strokes.
 * - Once a pen has drawn, touches are ignored, so a hand resting on the screen doesn't draw. A pen coming down while a
 *   touch draws takes over from it, since the touch was most likely the hand holding the pen.
 * - One pointer draws at a time, so a second finger doesn't start a second stroke.
 * - Touches on the canvas don't reach the browser's own gestures, which on iPadOS can cancel a stroke, or take a quick
 *   second stroke as a double tap.
 * - Undo and redo keep snapshots of the stroke list. Strokes never change once drawn, so snapshots share them.
 */
export class SketchPad {
  private elements: SketchPadElements;
  private renderer: SketchRenderer;
  private onChange: () => void;
  private controller = new AbortController();
  private strokes: readonly Stroke[];
  private past: (readonly Stroke[])[] = [];
  private future: (readonly Stroke[])[] = [];
  private tool: SketchTool = 'pen';
  private color: InkColor = 'ink';
  private palette: Palette;
  private penSeen = false;
  private active: {
    pointerId: number;
    pointerType: string;
    origin: DOMRect;
    points: number[];
    predicted: number[];
  } | null = null;
  private frame = 0;
  private resizeObserver: ResizeObserver | null = null;

  constructor(elements: SketchPadElements, renderer: SketchRenderer, strokes: readonly Stroke[], onChange: () => void) {
    this.elements = elements;
    this.renderer = renderer;
    this.strokes = strokes;
    this.onChange = onChange;
    this.palette = this.readPalette();

    this.listen();
    this.watchSize();
  }

  getStrokes(): readonly Stroke[] {
    return this.strokes;
  }

  getPalette(): Palette {
    return this.palette;
  }

  setTool(tool: SketchTool): void {
    this.tool = tool;
  }

  setColor(color: InkColor): void {
    this.color = color;
  }

  canUndo(): boolean {
    return this.past.length > 0;
  }

  canRedo(): boolean {
    return this.future.length > 0;
  }

  undo(): void {
    const previous = this.past.pop();
    if (!previous) {
      return;
    }
    this.future.push(this.strokes);
    this.replace(previous);
  }

  redo(): void {
    const next = this.future.pop();
    if (!next) {
      return;
    }
    this.past.push(this.strokes);
    this.replace(next);
  }

  /**
   * Shows another sketch, with no undo history.
   */
  load(strokes: readonly Stroke[]): void {
    this.cancelStroke();
    this.past = [];
    this.future = [];
    this.strokes = strokes;
    this.renderer.drawAll(this.strokes, this.palette);
  }

  clear(): void {
    if (this.strokes.length === 0) {
      return;
    }
    this.commit([]);
  }

  /**
   * Re-reads the ink colours and redraws, such as after the theme changes.
   */
  refreshColors(): void {
    this.palette = this.readPalette();
    this.renderer.drawAll(this.strokes, this.palette);
  }

  /**
   * Sizes the surface and redraws. The surface's `ResizeObserver` calls it, and tests call it directly.
   */
  resize(width: number, height: number, pixelRatio: number): void {
    this.renderer.resize(width, height, pixelRatio);
    this.renderer.drawAll(this.strokes, this.palette);
  }

  destroy(): void {
    this.controller.abort();
    this.resizeObserver?.disconnect();
    this.cancelStroke();
  }

  private readPalette(): Palette {
    const colors = {} as Record<InkColor, string>;
    for (const color of INK_COLORS) {
      colors[color] = 'currentColor';
    }

    for (const swatch of this.elements.swatches) {
      const name = swatch.dataset.color;
      if (isInkColor(name)) {
        colors[name] = getComputedStyle(swatch).color || colors[name];
      }
    }
    return colors;
  }

  private watchSize(): void {
    const {surface} = this.elements;
    const win = surface.ownerDocument.defaultView;
    if (!win || !('ResizeObserver' in win)) {
      return;
    }

    this.resizeObserver = new win.ResizeObserver(([entry]) => {
      if (!entry) {
        return;
      }
      const {inlineSize, blockSize} = entry.contentBoxSize[0] ?? {inlineSize: 0, blockSize: 0};
      this.resize(inlineSize, blockSize, win.devicePixelRatio || 1);
    });
    this.resizeObserver.observe(surface);
  }

  private listen(): void {
    const {signal} = this.controller;
    const {input} = this.elements;

    input.addEventListener('pointerdown', (event) => this.start(event), {signal});
    input.addEventListener('pointermove', (event) => this.move(event), {signal});
    input.addEventListener('pointerup', (event) => this.finish(event), {signal});
    input.addEventListener('pointercancel', (event) => this.finish(event), {signal});

    // `touch-action: none` stops scrolling and zooming, but not every gesture iPadOS watches touches for.
    const blockGestures = (event: Event): void => event.preventDefault();
    input.addEventListener('touchstart', blockGestures, {signal, passive: false});
    input.addEventListener('touchmove', blockGestures, {signal, passive: false});
  }

  private start(event: PointerEvent): void {
    if (event.pointerType === 'mouse' && event.button !== 0) {
      return;
    }
    if (event.pointerType === 'pen') {
      this.penSeen = true;
    }
    if (event.pointerType === 'touch' && this.penSeen) {
      return;
    }
    if (this.active) {
      if (event.pointerType !== 'pen' || this.active.pointerType !== 'touch') {
        return;
      }
      this.discardStroke();
    }

    event.preventDefault();
    this.elements.input.setPointerCapture?.(event.pointerId);
    this.active = {
      pointerId: event.pointerId,
      pointerType: event.pointerType,
      origin: this.elements.input.getBoundingClientRect(),
      points: [],
      predicted: [],
    };

    if (this.tool === 'eraser') {
      // One undo step for the whole sweep, recorded only if it erases something.
      this.past.push(this.strokes);
      this.future = [];
    }
    this.addSamples([event]);
  }

  private move(event: PointerEvent): void {
    if (event.pointerId !== this.active?.pointerId) {
      return;
    }

    const coalesced = event.getCoalescedEvents?.() ?? [];
    this.addSamples(coalesced.length > 0 ? coalesced : [event]);

    if (this.tool === 'pen') {
      this.active.predicted = this.toPoints(event.getPredictedEvents?.() ?? []);
    }
  }

  private finish(event: PointerEvent): void {
    const active = this.active;
    if (event.pointerId !== active?.pointerId) {
      return;
    }

    this.cancelStroke();

    if (this.tool === 'eraser') {
      // The sweep erased nothing, so it isn't an undo step.
      if (this.past.at(-1) === this.strokes) {
        this.past.pop();
      } else {
        this.onChange();
      }
      return;
    }

    if (active.points.length === 0) {
      return;
    }
    const stroke: Stroke = {color: this.color, points: active.points};
    this.commit([...this.strokes, stroke], stroke);
  }

  /**
   * Drops the stroke in progress and undoes what it did, such as when a pen takes over from a palm.
   */
  private discardStroke(): void {
    this.cancelStroke();
    if (this.tool !== 'eraser') {
      return;
    }

    const before = this.past.pop();
    if (before && before !== this.strokes) {
      this.strokes = before;
      this.renderer.drawAll(this.strokes, this.palette);
    }
  }

  /**
   * Stops drawing the stroke in progress, without keeping it.
   */
  private cancelStroke(): void {
    this.active = null;
    cancelAnimationFrame(this.frame);
    // A frame that never ran mustn't block the next stroke's first frame.
    this.frame = 0;
    this.renderer.drawLive(null, [], this.palette);
  }

  private toPoints(samples: readonly PointerEvent[]): number[] {
    const origin = this.active?.origin;
    if (!origin) {
      return [];
    }

    return samples.flatMap((sample) => [sample.clientX - origin.left, sample.clientY - origin.top, pointWidth(sample)]);
  }

  private addSamples(samples: readonly PointerEvent[]): void {
    const active = this.active;
    if (!active) {
      return;
    }

    const points = this.toPoints(samples);
    for (let offset = 0; offset < points.length; offset += POINT_SIZE) {
      const x = points[offset] ?? 0;
      const y = points[offset + 1] ?? 0;
      const width = points[offset + 2] ?? 0;

      if (this.tool === 'eraser') {
        this.eraseAt(x, y);
        continue;
      }

      const last = active.points.length - POINT_SIZE;
      if (
        last >= 0 &&
        Math.hypot(x - (active.points[last] ?? 0), y - (active.points[last + 1] ?? 0)) < MIN_POINT_DISTANCE
      ) {
        continue;
      }
      active.points.push(x, y, width);
    }

    if (this.tool === 'pen') {
      this.requestFrame();
    }
  }

  private eraseAt(x: number, y: number): void {
    const kept = this.strokes.filter((stroke) => !strokeHits(stroke, x, y, ERASER_RADIUS));
    if (kept.length === this.strokes.length) {
      return;
    }

    this.strokes = kept;
    this.renderer.drawAll(this.strokes, this.palette);
  }

  private requestFrame(): void {
    if (this.frame) {
      return;
    }

    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      const active = this.active;
      if (!active) {
        return;
      }
      this.renderer.drawLive({color: this.color, points: active.points}, active.predicted, this.palette);
    });
  }

  /**
   * Makes `strokes` the sketch, as one undo step. A single added stroke is drawn on top of the others, and anything
   * else redraws the lot.
   */
  private commit(strokes: readonly Stroke[], added?: Stroke): void {
    this.past.push(this.strokes);
    this.future = [];
    this.strokes = strokes;

    if (added) {
      this.renderer.drawFinished(added, this.palette);
    } else {
      this.renderer.drawAll(this.strokes, this.palette);
    }

    this.onChange();
  }

  private replace(strokes: readonly Stroke[]): void {
    this.strokes = strokes;
    this.renderer.drawAll(this.strokes, this.palette);
    this.onChange();
  }
}
