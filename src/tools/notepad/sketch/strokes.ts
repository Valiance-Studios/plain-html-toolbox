/**
 * Strokes and the geometry they need: widths from pressure and tilt, smoothing, hit testing, and SVG export.
 * Nothing here touches the DOM, so the renderer and the tests share it.
 */

import {isOneOf} from '@lib/guards';

export const INK_COLORS = ['ink', 'red', 'blue', 'green'] as const;
export type InkColor = (typeof INK_COLORS)[number];

export function isInkColor(value: unknown): value is InkColor {
  return isOneOf(INK_COLORS, value);
}

/**
 * Colours resolved for the current theme, such as `rgb(29, 29, 31)` for `ink` in the light theme.
 */
export type Palette = Readonly<Record<InkColor, string>>;

export interface Stroke {
  readonly color: InkColor;

  /**
   * Flat `x, y, width` triples, in CSS pixels from the sketch's top left corner. Flat numbers store compactly and
   * copy quickly into IndexedDB.
   */
  readonly points: readonly number[];
}

export const POINT_SIZE = 3;

export function isStroke(value: unknown): value is Stroke {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const {color, points} = value as Record<string, unknown>;
  return (
    isInkColor(color) &&
    Array.isArray(points) &&
    points.length >= POINT_SIZE &&
    points.length % POINT_SIZE === 0 &&
    points.every((n) => typeof n === 'number' && Number.isFinite(n))
  );
}

/**
 * What a pointer sample says about the pen. Mice and fingers report no useful pressure, so only pens vary.
 */
export interface PenSample {
  readonly pointerType: string;
  readonly pressure: number;

  /**
   * The pen's angle from the screen, from 0 (lying flat) to π/2 (upright). Missing where browsers don't report it.
   */
  readonly altitudeAngle?: number;
}

export const BASE_WIDTH = 3;

/**
 * A pen draws thinner when pressed lightly and wider when pressed hard, and wider again when tilted, like the side
 * of a pencil lead.
 */
export function pointWidth(sample: PenSample, base = BASE_WIDTH): number {
  if (sample.pointerType !== 'pen') {
    return base;
  }

  const pressure = Math.min(Math.max(sample.pressure, 0), 1);
  const altitude = sample.altitudeAngle ?? Math.PI / 2;
  const tilt = 1 + 0.8 * (1 - Math.min(Math.max(altitude, 0), Math.PI / 2) / (Math.PI / 2));

  return base * (0.35 + 1.3 * pressure) * tilt;
}

export interface Point {
  readonly x: number;
  readonly y: number;
  readonly width: number;
}

export function pointAt(points: readonly number[], index: number): Point {
  const offset = index * POINT_SIZE;
  return {x: points[offset] ?? 0, y: points[offset + 1] ?? 0, width: points[offset + 2] ?? 0};
}

export function pointCount(points: readonly number[]): number {
  return Math.floor(points.length / POINT_SIZE);
}

/**
 * A quadratic curve from `start` to `end`, bending towards `control`.
 */
export interface Segment {
  readonly start: Point;
  readonly control: Point;
  readonly end: Point;
  readonly width: number;
}

const midpoint = (a: Point, b: Point): Point => ({
  x: (a.x + b.x) / 2,
  y: (a.y + b.y) / 2,
  width: (a.width + b.width) / 2,
});

/**
 * Smooths a stroke by curving through the midpoints between samples, using each sample as a control point, so
 * the line has no corners where samples meet. A single sample gives no segments: it's drawn as a dot.
 */
export function strokeSegments(points: readonly number[]): Segment[] {
  const count = pointCount(points);
  if (count < 2) {
    return [];
  }

  const segments: Segment[] = [];
  let start = pointAt(points, 0);

  for (let index = 1; index < count; index++) {
    const control = pointAt(points, index - 1);
    const current = pointAt(points, index);
    const end = index === count - 1 ? current : midpoint(control, current);
    segments.push({start, control, end, width: (start.width + end.width) / 2});
    start = end;
  }

  return segments;
}

function distanceToSegment(px: number, py: number, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSquared = dx * dx + dy * dy;
  const t = lengthSquared === 0 ? 0 : Math.min(Math.max(((px - a.x) * dx + (py - a.y) * dy) / lengthSquared, 0), 1);
  return Math.hypot(px - (a.x + t * dx), py - (a.y + t * dy));
}

/**
 * Whether a circle at `x, y` touches the stroke. The eraser uses it to remove whole strokes.
 */
export function strokeHits(stroke: Stroke, x: number, y: number, radius: number): boolean {
  const count = pointCount(stroke.points);

  for (let index = 0; index < count; index++) {
    const current = pointAt(stroke.points, index);
    const previous = index > 0 ? pointAt(stroke.points, index - 1) : current;
    if (distanceToSegment(x, y, previous, current) <= radius + current.width / 2) {
      return true;
    }
  }

  return false;
}

export interface Bounds {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/**
 * The box every stroke fits in, including its width, or `null` with no strokes.
 */
export function strokeBounds(strokes: readonly Stroke[]): Bounds | null {
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;

  for (const stroke of strokes) {
    for (let index = 0; index < pointCount(stroke.points); index++) {
      const {x, y, width} = pointAt(stroke.points, index);
      left = Math.min(left, x - width / 2);
      top = Math.min(top, y - width / 2);
      right = Math.max(right, x + width / 2);
      bottom = Math.max(bottom, y + width / 2);
    }
  }

  return Number.isFinite(left) ? {x: left, y: top, width: right - left, height: bottom - top} : null;
}

/**
 * Space around the strokes in exported images.
 */
export const EXPORT_MARGIN = 16;

const round = (n: number): number => Math.round(n * 100) / 100;

/**
 * An SVG of the strokes, cropped to them with a margin, on a background colour. Neighbouring segments of about
 * the same width share a `<path>`, so pen pressure survives without one element per segment.
 */
export function strokesToSvg(
  strokes: readonly Stroke[],
  palette: Palette,
  background: string,
  margin = EXPORT_MARGIN,
): string {
  const bounds = strokeBounds(strokes) ?? {x: 0, y: 0, width: 0, height: 0};
  const left = bounds.x - margin;
  const top = bounds.y - margin;
  const width = round(bounds.width + margin * 2);
  const height = round(bounds.height + margin * 2);
  const move = (point: Point): string => `${round(point.x - left)} ${round(point.y - top)}`;
  const elements: string[] = [];

  for (const stroke of strokes) {
    const color = palette[stroke.color];
    const segments = strokeSegments(stroke.points);

    if (segments.length === 0) {
      const dot = pointAt(stroke.points, 0);
      const [cx, cy] = move(dot).split(' ');
      elements.push(`<circle cx="${cx}" cy="${cy}" r="${round(dot.width / 2)}" fill="${color}"/>`);
      continue;
    }

    let path = '';
    let pathWidth = 0;
    const flush = (): void => {
      if (path) {
        elements.push(`<path d="${path}" stroke="${color}" stroke-width="${pathWidth}"/>`);
      }
      path = '';
    };

    for (const segment of segments) {
      // Half-pixel steps: finer than the eye can see, coarse enough to merge most segments.
      const segmentWidth = Math.max(Math.round(segment.width * 2) / 2, 0.5);
      if (segmentWidth !== pathWidth) {
        flush();
        pathWidth = segmentWidth;
        path = `M${move(segment.start)}`;
      }
      path += ` Q${move(segment.control)} ${move(segment.end)}`;
    }
    flush();
  }

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`,
    `<rect width="100%" height="100%" fill="${background}"/>`,
    `<g fill="none" stroke-linecap="round" stroke-linejoin="round">`,
    ...elements,
    '</g>',
    '</svg>',
  ].join('\n');
}
