import type {Palette, Stroke} from './strokes';

import {describe, expect, it} from 'vite-plus/test';
import {
  BASE_WIDTH,
  EXPORT_MARGIN,
  isStroke,
  pointWidth,
  strokeBounds,
  strokeHits,
  strokeSegments,
  strokesToSvg,
} from './strokes';

const PALETTE: Palette = {ink: '#111', red: '#c00', blue: '#00c', green: '#0c0'};

describe('isStroke', () => {
  it('should accept whole points of finite numbers in a known colour', () => {
    expect(isStroke({color: 'blue', points: [0, 0, 3, 10, 10, 3]})).toBe(true);
  });

  it('should reject anything else', () => {
    expect(isStroke({color: 'blue', points: []})).toBe(false);
    expect(isStroke({color: 'blue', points: [0, 0]})).toBe(false);
    expect(isStroke({color: 'blue', points: [0, 0, Number.NaN]})).toBe(false);
    expect(isStroke({color: 'pink', points: [0, 0, 3]})).toBe(false);
    expect(isStroke('stroke')).toBe(false);
  });
});

describe('pointWidth', () => {
  it('should give mice and fingers the base width, whatever they report', () => {
    expect(pointWidth({pointerType: 'mouse', pressure: 0.5})).toBe(BASE_WIDTH);
    expect(pointWidth({pointerType: 'touch', pressure: 1})).toBe(BASE_WIDTH);
  });

  it('should draw a pen wider when pressed harder', () => {
    const light = pointWidth({pointerType: 'pen', pressure: 0.1});
    const hard = pointWidth({pointerType: 'pen', pressure: 0.9});

    expect(hard).toBeGreaterThan(light);
  });

  it('should draw a pen wider when tilted', () => {
    const upright = pointWidth({pointerType: 'pen', pressure: 0.5, altitudeAngle: Math.PI / 2});
    const tilted = pointWidth({pointerType: 'pen', pressure: 0.5, altitudeAngle: Math.PI / 8});

    expect(tilted).toBeGreaterThan(upright);
  });

  it('should treat out-of-range pressure as its nearest limit', () => {
    expect(pointWidth({pointerType: 'pen', pressure: 5})).toBe(pointWidth({pointerType: 'pen', pressure: 1}));
  });
});

describe('strokeSegments', () => {
  it('should give no segments for a single point, which is drawn as a dot', () => {
    expect(strokeSegments([5, 5, 3])).toEqual([]);
  });

  it('should join the segments end to start, from the first point to the last', () => {
    const segments = strokeSegments([0, 0, 2, 10, 0, 2, 20, 10, 4]);

    expect(segments).toHaveLength(2);
    expect(segments[0]?.start).toEqual({x: 0, y: 0, width: 2});
    expect(segments[0]?.end).toEqual(segments[1]?.start);
    expect(segments[1]?.end).toEqual({x: 20, y: 10, width: 4});
  });
});

describe('strokeHits', () => {
  const line: Stroke = {color: 'ink', points: [0, 0, 2, 100, 0, 2]};

  it('should hit anywhere along the line, not just at its points', () => {
    expect(strokeHits(line, 50, 5, 5)).toBe(true);
  });

  it('should miss when the eraser is further away than its radius and the line', () => {
    expect(strokeHits(line, 50, 7, 5)).toBe(false);
  });

  it('should hit a single dot', () => {
    expect(strokeHits({color: 'ink', points: [10, 10, 4]}, 14, 10, 2)).toBe(true);
  });
});

describe('strokeBounds', () => {
  it('should include half of each point’s width', () => {
    const bounds = strokeBounds([
      {color: 'ink', points: [10, 20, 4]},
      {color: 'red', points: [30, 5, 2, 40, 50, 2]},
    ]);

    expect(bounds).toEqual({x: 8, y: 4, width: 33, height: 47});
  });

  it('should be null with no strokes', () => {
    expect(strokeBounds([])).toBeNull();
  });
});

describe('strokesToSvg', () => {
  it('should crop to the strokes with a margin, on the background', () => {
    const svg = strokesToSvg([{color: 'ink', points: [100, 100, 4, 140, 100, 4]}], PALETTE, '#fff');
    const size = 44 + EXPORT_MARGIN * 2;

    expect(svg).toContain(`width="${size}" height="${4 + EXPORT_MARGIN * 2}"`);
    expect(svg).toContain('<rect width="100%" height="100%" fill="#fff"/>');
    expect(svg).toContain(`M${EXPORT_MARGIN + 2} ${EXPORT_MARGIN + 2}`);
  });

  it('should draw each stroke in its colour from the palette', () => {
    const svg = strokesToSvg(
      [
        {color: 'red', points: [0, 0, 2, 10, 10, 2]},
        {color: 'blue', points: [20, 20, 2, 30, 30, 2]},
      ],
      PALETTE,
      '#fff',
    );

    expect(svg).toContain('stroke="#c00"');
    expect(svg).toContain('stroke="#00c"');
  });

  it('should draw a single point as a dot', () => {
    expect(strokesToSvg([{color: 'green', points: [5, 5, 6]}], PALETTE, '#fff')).toContain(
      `<circle cx="${EXPORT_MARGIN + 3}" cy="${EXPORT_MARGIN + 3}" r="3" fill="#0c0"/>`,
    );
  });

  it('should share a path between segments of about the same width', () => {
    const svg = strokesToSvg([{color: 'ink', points: [0, 0, 2, 10, 0, 2, 20, 0, 2, 30, 0, 2]}], PALETTE, '#fff');

    expect(svg.match(/<path /g)).toHaveLength(1);
  });

  it('should start a new path where the width changes', () => {
    const svg = strokesToSvg([{color: 'ink', points: [0, 0, 2, 10, 0, 2, 20, 0, 8, 30, 0, 8]}], PALETTE, '#fff');

    expect(svg.match(/<path /g)?.length).toBeGreaterThan(1);
  });
});
