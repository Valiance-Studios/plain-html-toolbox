import type {EdgeReading, SurfaceReading} from './tilt';

import {describe, expect, it} from 'vite-plus/test';
import {isLevel, LevelMeter, NO_ZERO, parseZero, zeroFrom} from './tilt';

const surface = (meter: LevelMeter, beta: number, gamma: number, angle = 0): SurfaceReading => {
  const reading = meter.next(beta, gamma, angle);
  if (reading.mode !== 'surface') {
    throw new Error('Expected a surface reading.');
  }
  return reading;
};

const edge = (meter: LevelMeter, beta: number, gamma: number, angle = 0): EdgeReading => {
  const reading = meter.next(beta, gamma, angle);
  if (reading.mode !== 'edge') {
    throw new Error('Expected an edge reading.');
  }
  return reading;
};

describe('LevelMeter on a surface', () => {
  it('reads level when flat', () => {
    const reading = surface(new LevelMeter(1), 0, 0);
    expect(reading.tilt).toBeCloseTo(0);
    expect(isLevel(reading)).toBe(true);
  });

  it('reads a raised top edge as positive y', () => {
    const reading = surface(new LevelMeter(1), 5, 0);
    expect(reading.y).toBeCloseTo(5);
    expect(reading.x).toBeCloseTo(0);
  });

  it('reads a raised right edge as positive x', () => {
    // Gamma is positive when the right edge dips.
    expect(surface(new LevelMeter(1), 0, -3).x).toBeCloseTo(3);
  });

  it('measures in the screen’s axes when it has rotated', () => {
    // Top to the left, so the device's raised top is the screen's left edge.
    expect(surface(new LevelMeter(1), 5, 0, 90).x).toBeCloseTo(-5);
  });

  it('smooths jitter', () => {
    const meter = new LevelMeter(0.5);
    surface(meter, 0, 0);
    expect(surface(meter, 4, 0).y).toBeLessThan(4);
  });
});

describe('LevelMeter on an edge', () => {
  it('switches to the edge level when stood up, and back when laid down, with some overlap', () => {
    const meter = new LevelMeter(1);
    expect(meter.next(50, 0, 0).mode).toBe('surface');
    expect(meter.next(60, 0, 0).mode).toBe('edge');
    expect(meter.next(50, 0, 0).mode).toBe('edge');
    expect(meter.next(40, 0, 0).mode).toBe('surface');
  });

  it('reads how far from upright, positive when the right end is higher', () => {
    const meter = new LevelMeter(1);
    const reading = edge(meter, 88, -45);
    expect(reading.quarterTurns).toBe(0);
    expect(reading.angle).toBeGreaterThan(0);
  });

  it('reads level when upright', () => {
    const reading = edge(new LevelMeter(1), 90, 0);
    expect(reading.angle).toBeCloseTo(0);
    expect(isLevel(reading)).toBe(true);
  });

  it('finds the edge nearest the ground when the screen has not rotated', () => {
    // Lying on its left edge: up is towards the right edge.
    expect(edge(new LevelMeter(1), 0, -90).quarterTurns).toBe(1);
  });
});

describe('zero', () => {
  it('makes the current reading level, keeping the other mode’s zero', () => {
    const meter = new LevelMeter(1);
    const reading = surface(meter, 2, -1);
    const zero = zeroFrom(reading, {...NO_ZERO, angle: 3});
    expect(zero.angle).toBe(3);
    expect(isLevel(meter.next(2, -1, 0, zero))).toBe(true);
  });

  it('accepts only saved zeros it could have made', () => {
    expect(parseZero({x: 1, y: 2, angle: 0})).toEqual({x: 1, y: 2, angle: 0});
    expect(parseZero({x: 1, y: 2})).toBeUndefined();
    expect(parseZero({x: 90, y: 0, angle: 0})).toBeUndefined();
  });
});
