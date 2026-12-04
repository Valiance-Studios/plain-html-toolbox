import type {Palette, Stroke} from './strokes';

import {EXPORT_MARGIN, pointAt, strokeBounds, strokeSegments} from './strokes';

/**
 * Draws a sketch. The sketch pad knows only this interface, so another renderer, such as one using WebGPU, can
 * replace the 2D canvas one.
 */
export interface SketchRenderer {
  /**
   * Sizes the drawing surface, in CSS pixels, at the screen's pixel ratio. Clears it.
   */
  resize(width: number, height: number, pixelRatio: number): void;

  /**
   * Clears the finished strokes and draws these instead, such as after an undo or a theme change.
   */
  drawAll(strokes: readonly Stroke[], palette: Palette): void;

  /**
   * Adds one finished stroke to those already drawn.
   */
  drawFinished(stroke: Stroke, palette: Palette): void;

  /**
   * Shows the stroke being drawn, replacing the last one shown, or clears it with `null`. `predicted` points run
   * ahead of the pen and are drawn but never kept.
   */
  drawLive(stroke: Stroke | null, predicted: readonly number[], palette: Palette): void;
}

function context(canvas: HTMLCanvasElement, options?: CanvasRenderingContext2DSettings): CanvasRenderingContext2D {
  const context2d = canvas.getContext('2d', options);
  if (!context2d) {
    throw new Error('Cannot draw the sketch: this browser has no 2D canvas.');
  }
  return context2d;
}

/**
 * Draws one stroke as smoothed curves, each with its own width, so pen pressure shows along the line.
 */
export function paintStroke(target: CanvasRenderingContext2D, stroke: Stroke, palette: Palette): void {
  const color = palette[stroke.color];
  const segments = strokeSegments(stroke.points);

  if (segments.length === 0) {
    const dot = pointAt(stroke.points, 0);
    target.fillStyle = color;
    target.beginPath();
    target.arc(dot.x, dot.y, dot.width / 2, 0, Math.PI * 2);
    target.fill();
    return;
  }

  target.strokeStyle = color;
  target.lineCap = 'round';
  target.lineJoin = 'round';
  for (const {start, control, end, width} of segments) {
    target.lineWidth = width;
    target.beginPath();
    target.moveTo(start.x, start.y);
    target.quadraticCurveTo(control.x, control.y, end.x, end.y);
    target.stroke();
  }
}

/**
 * Two stacked canvases: `finished` holds the kept strokes, and `live` holds only the stroke being drawn, so each
 * frame redraws one stroke rather than the whole sketch.
 *
 * `live` mustn't ask for a `desynchronized` context. Chrome on Windows shows one as an opaque overlay, so its clear
 * pixels show as black and hide the finished strokes beneath it.
 */
export function createCanvasRenderer(finished: HTMLCanvasElement, live: HTMLCanvasElement): SketchRenderer {
  const finishedContext = context(finished);
  const liveContext = context(live);
  let size = {width: 0, height: 0, pixelRatio: 1};

  const clear = (target: CanvasRenderingContext2D): void => {
    target.setTransform(1, 0, 0, 1, 0, 0);
    target.clearRect(0, 0, target.canvas.width, target.canvas.height);
    target.setTransform(size.pixelRatio, 0, 0, size.pixelRatio, 0, 0);
  };

  return {
    resize(width, height, pixelRatio) {
      size = {width, height, pixelRatio};
      for (const canvas of [finished, live]) {
        canvas.width = Math.round(width * pixelRatio);
        canvas.height = Math.round(height * pixelRatio);
      }
      clear(finishedContext);
      clear(liveContext);
    },
    drawAll(strokes, palette) {
      clear(finishedContext);
      for (const stroke of strokes) {
        paintStroke(finishedContext, stroke, palette);
      }
    },
    drawFinished(stroke, palette) {
      paintStroke(finishedContext, stroke, palette);
    },
    drawLive(stroke, predicted, palette) {
      clear(liveContext);
      if (!stroke) {
        return;
      }
      paintStroke(liveContext, {...stroke, points: [...stroke.points, ...predicted]}, palette);
    },
  };
}

/**
 * A PNG of the strokes, cropped to them with a margin, on a background colour, or `null` with no strokes. It's drawn
 * at `pixelRatio`, so it's as sharp as the screen it was drawn on.
 */
export function strokesToPng(
  doc: Document,
  strokes: readonly Stroke[],
  palette: Palette,
  background: string,
  pixelRatio: number,
): Promise<Blob | null> {
  const bounds = strokeBounds(strokes);
  if (!bounds) {
    return Promise.resolve(null);
  }

  const canvas = doc.createElement('canvas');
  canvas.width = Math.ceil((bounds.width + EXPORT_MARGIN * 2) * pixelRatio);
  canvas.height = Math.ceil((bounds.height + EXPORT_MARGIN * 2) * pixelRatio);

  const target = context(canvas);
  target.fillStyle = background;
  target.fillRect(0, 0, canvas.width, canvas.height);
  target.setTransform(
    pixelRatio,
    0,
    0,
    pixelRatio,
    (EXPORT_MARGIN - bounds.x) * pixelRatio,
    (EXPORT_MARGIN - bounds.y) * pixelRatio,
  );
  for (const stroke of strokes) {
    paintStroke(target, stroke, palette);
  }

  return new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
}
