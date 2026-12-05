import type {SketchRenderer} from './renderer';
import type {Stroke} from './strokes';

import {afterEach, beforeEach, describe, expect, it, vi} from 'vite-plus/test';
import {SketchPad} from './sketchPad';

/**
 * Records what the sketch pad asks to draw, since jsdom has no canvas.
 */
function createFakeRenderer() {
  const renderer = {
    drawn: [] as (readonly Stroke[])[],
    live: [] as (Stroke | null)[],
    resize: vi.fn<SketchRenderer['resize']>(),
    drawAll: vi.fn<SketchRenderer['drawAll']>((strokes) => renderer.drawn.push(strokes)),
    drawFinished: vi.fn<SketchRenderer['drawFinished']>(),
    drawLive: vi.fn<SketchRenderer['drawLive']>((stroke) => renderer.live.push(stroke)),
  };
  return renderer;
}

describe('SketchPad', () => {
  let surface: HTMLElement;
  let input: HTMLElement;
  let swatch: HTMLElement;
  let renderer: ReturnType<typeof createFakeRenderer>;
  let onChange: ReturnType<typeof vi.fn<() => void>>;
  let pad: SketchPad;

  const create = (strokes: readonly Stroke[] = []): SketchPad =>
    new SketchPad({surface, input, swatches: [swatch]}, renderer, strokes, onChange);

  const pointer = (type: string, x: number, y: number, init: PointerEventInit = {}): PointerEvent => {
    const event = new PointerEvent(type, {
      pointerId: 1,
      pointerType: 'mouse',
      button: 0,
      clientX: x,
      clientY: y,
      bubbles: true,
      cancelable: true,
      ...init,
    });
    input.dispatchEvent(event);
    return event;
  };

  const draw = (points: readonly [number, number][], init: PointerEventInit = {}): void => {
    const [first, ...rest] = points;
    if (!first) {
      return;
    }
    pointer('pointerdown', ...first, init);
    for (const point of rest) {
      pointer('pointermove', ...point, init);
    }
    const last = rest.at(-1) ?? first;
    pointer('pointerup', ...last, init);
  };

  beforeEach(() => {
    surface = document.createElement('div');
    input = document.createElement('canvas');
    swatch = document.createElement('label');
    swatch.dataset.color = 'red';
    swatch.style.color = 'rgb(200, 0, 0)';
    surface.append(input, swatch);
    document.body.append(surface);

    renderer = createFakeRenderer();
    onChange = vi.fn<() => void>();
    pad = create();
  });

  afterEach(() => {
    pad.destroy();
    surface.remove();
  });

  describe('Drawing', () => {
    it('should keep a stroke from where the pointer went down to where it went up', () => {
      draw([
        [10, 10],
        [20, 15],
        [30, 20],
      ]);

      expect(pad.getStrokes()).toEqual([{color: 'ink', points: [10, 10, 3, 20, 15, 3, 30, 20, 3]}]);
      expect(renderer.drawFinished).toHaveBeenCalledWith(pad.getStrokes()[0], pad.getPalette());
      expect(onChange).toHaveBeenCalledTimes(1);
    });

    it('should draw in the chosen colour', () => {
      pad.setColor('green');

      draw([[5, 5]]);

      expect(pad.getStrokes()[0]?.color).toBe('green');
    });

    it('should use every coalesced sample between moves', () => {
      pointer('pointerdown', 0, 0);
      const move = new PointerEvent('pointermove', {pointerId: 1, pointerType: 'mouse', clientX: 30, clientY: 0});
      const samples = [10, 20, 30].map(
        (x) => new PointerEvent('pointermove', {pointerId: 1, pointerType: 'mouse', clientX: x, clientY: 0}),
      );
      Object.defineProperty(move, 'getCoalescedEvents', {value: () => samples});
      input.dispatchEvent(move);
      pointer('pointerup', 30, 0);

      expect(pad.getStrokes()[0]?.points).toEqual([0, 0, 3, 10, 0, 3, 20, 0, 3, 30, 0, 3]);
    });

    it('should skip samples too close together to see', () => {
      draw([
        [0, 0],
        [0.2, 0.2],
        [5, 5],
      ]);

      expect(pad.getStrokes()[0]?.points).toEqual([0, 0, 3, 5, 5, 3]);
    });

    it('should vary the width with pen pressure', () => {
      pointer('pointerdown', 0, 0, {pointerType: 'pen', pressure: 0.1});
      pointer('pointermove', 10, 0, {pointerType: 'pen', pressure: 0.9});
      pointer('pointerup', 10, 0, {pointerType: 'pen'});

      const [, , light = 0, , , hard = 0] = pad.getStrokes()[0]?.points ?? [];
      expect(hard).toBeGreaterThan(light);
    });

    it('should show the stroke while it is drawn, and clear it once kept', async () => {
      pointer('pointerdown', 0, 0);
      pointer('pointermove', 10, 10);
      await vi.waitFor(() => expect(renderer.live.at(-1)?.points).toEqual([0, 0, 3, 10, 10, 3]));

      pointer('pointerup', 10, 10);
      expect(renderer.live.at(-1)).toBeNull();
    });

    it('should keep showing strokes as they are drawn after the first', async () => {
      draw([
        [0, 0],
        [10, 10],
      ]);

      pointer('pointerdown', 50, 50);
      pointer('pointermove', 60, 60);

      await vi.waitFor(() => expect(renderer.live.at(-1)?.points).toEqual([50, 50, 3, 60, 60, 3]));
    });

    it('should ignore buttons other than the main mouse button', () => {
      draw([[5, 5]], {button: 2});

      expect(pad.getStrokes()).toEqual([]);
    });

    it('should let one pointer draw at a time', () => {
      pointer('pointerdown', 0, 0, {pointerType: 'touch', pointerId: 1});
      pointer('pointerdown', 50, 50, {pointerType: 'touch', pointerId: 2});
      pointer('pointermove', 60, 60, {pointerType: 'touch', pointerId: 2});
      pointer('pointerup', 60, 60, {pointerType: 'touch', pointerId: 2});
      pointer('pointerup', 0, 0, {pointerType: 'touch', pointerId: 1});

      expect(pad.getStrokes()).toEqual([{color: 'ink', points: [0, 0, 3]}]);
    });

    it('should ignore touches once a pen has drawn, so a resting palm does nothing', () => {
      draw([[0, 0]], {pointerType: 'pen', pressure: 0.5});

      draw(
        [
          [40, 40],
          [50, 50],
        ],
        {pointerType: 'touch', pointerId: 2},
      );

      expect(pad.getStrokes()).toHaveLength(1);
    });

    it('should let a pen take over from a touch, dropping what the touch drew', () => {
      pointer('pointerdown', 0, 0, {pointerType: 'touch', pointerId: 1});
      pointer('pointermove', 10, 10, {pointerType: 'touch', pointerId: 1});
      draw(
        [
          [40, 40],
          [50, 50],
        ],
        {pointerType: 'pen', pointerId: 2, pressure: 0.5},
      );
      pointer('pointerup', 10, 10, {pointerType: 'touch', pointerId: 1});

      expect(pad.getStrokes()).toHaveLength(1);
      expect(pad.getStrokes()[0]?.points.slice(0, 2)).toEqual([40, 40]);
    });

    it('should undo what a touch erased when a pen takes over from it', () => {
      const kept: Stroke = {color: 'ink', points: [10, 10, 3]};
      pad.destroy();
      pad = create([kept]);
      pad.setTool('eraser');

      pointer('pointerdown', 10, 10, {pointerType: 'touch', pointerId: 1});
      pointer('pointerdown', 80, 80, {pointerType: 'pen', pointerId: 2});
      pointer('pointerup', 80, 80, {pointerType: 'pen', pointerId: 2});

      expect(pad.getStrokes()).toEqual([kept]);
      expect(pad.canUndo()).toBe(false);
    });

    it("should keep touches on the canvas from the browser's own gestures", () => {
      for (const type of ['touchstart', 'touchmove']) {
        const event = new Event(type, {bubbles: true, cancelable: true});
        input.dispatchEvent(event);
        expect(event.defaultPrevented).toBe(true);
      }
    });

    it('should keep what was drawn when the browser cancels the pointer', () => {
      pointer('pointerdown', 0, 0);
      pointer('pointercancel', 0, 0);

      expect(pad.getStrokes()).toHaveLength(1);
    });
  });

  describe('Erasing', () => {
    const strokes: Stroke[] = [
      {color: 'ink', points: [0, 0, 3, 100, 0, 3]},
      {color: 'red', points: [0, 50, 3, 100, 50, 3]},
    ];

    beforeEach(() => {
      pad.destroy();
      pad = create(strokes);
      pad.setTool('eraser');
    });

    it('should remove whole strokes the eraser touches', () => {
      draw([
        [50, 2],
        [60, 2],
      ]);

      expect(pad.getStrokes()).toEqual([strokes[1]]);
      expect(onChange).toHaveBeenCalledTimes(1);
    });

    it('should undo a whole sweep in one step', () => {
      draw([
        [10, 0],
        [10, 25],
        [10, 50],
      ]);
      expect(pad.getStrokes()).toEqual([]);

      pad.undo();

      expect(pad.getStrokes()).toEqual(strokes);
    });

    it('should not add an undo step for a sweep that erased nothing', () => {
      draw([[50, 25]]);

      expect(pad.canUndo()).toBe(false);
      expect(onChange).not.toHaveBeenCalled();
    });
  });

  describe('History', () => {
    it('should undo and redo strokes', () => {
      draw([[0, 0]]);
      draw([[10, 10]]);

      pad.undo();
      expect(pad.getStrokes()).toHaveLength(1);
      expect(pad.canRedo()).toBe(true);

      pad.redo();
      expect(pad.getStrokes()).toHaveLength(2);
      expect(pad.canRedo()).toBe(false);
    });

    it('should forget what could be redone once something new is drawn', () => {
      draw([[0, 0]]);
      pad.undo();

      draw([[10, 10]]);

      expect(pad.canRedo()).toBe(false);
    });

    it('should clear as one undoable step', () => {
      draw([[0, 0]]);
      draw([[10, 10]]);

      pad.clear();
      expect(pad.getStrokes()).toEqual([]);

      pad.undo();
      expect(pad.getStrokes()).toHaveLength(2);
    });

    it('should start a loaded sketch with no history', () => {
      draw([[0, 0]]);

      pad.load([{color: 'blue', points: [1, 1, 3]}]);

      expect(pad.canUndo()).toBe(false);
      expect(pad.getStrokes()).toEqual([{color: 'blue', points: [1, 1, 3]}]);
      expect(renderer.drawn.at(-1)).toEqual(pad.getStrokes());
    });
  });

  describe('Colours', () => {
    it('should read ink colours from the swatches', () => {
      expect(pad.getPalette().red).toBe('rgb(200, 0, 0)');
    });

    it('should redraw in new colours when asked', () => {
      swatch.style.color = 'rgb(255, 100, 100)';

      pad.refreshColors();

      expect(renderer.drawAll).toHaveBeenLastCalledWith([], expect.objectContaining({red: 'rgb(255, 100, 100)'}));
    });
  });

  it('should redraw everything at the new size', () => {
    draw([[0, 0]]);

    pad.resize(300, 200, 2);

    expect(renderer.resize).toHaveBeenCalledWith(300, 200, 2);
    expect(renderer.drawn.at(-1)).toEqual(pad.getStrokes());
  });

  it('should stop drawing once destroyed', () => {
    pad.destroy();

    draw([[0, 0]]);

    expect(pad.getStrokes()).toEqual([]);
  });
});
