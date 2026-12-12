import type {OrientationReading} from '@lib/orientation';

import {describe, expect, it} from 'vite-plus/test';
import {cardinalOf, headingOf, HeadingSmoother, isTooTilted, needsCalibration, turnBetween} from './heading';

const reading = (overrides: Partial<OrientationReading>): OrientationReading => ({
  alpha: 0,
  beta: 0,
  gamma: 0,
  compassHeading: null,
  compassAccuracy: null,
  absolute: true,
  ...overrides,
});

describe('headingOf', () => {
  it("uses Safari's own heading where there is one", () => {
    expect(headingOf(reading({compassHeading: 123, alpha: 5}), 0)).toBe(123);
  });

  it('turns absolute alpha, which counts anticlockwise, into a heading', () => {
    expect(headingOf(reading({alpha: 90}), 0)).toBe(270);
    expect(headingOf(reading({alpha: 0}), 0)).toBe(0);
  });

  it('gives the heading of the top of the screen in landscape', () => {
    expect(headingOf(reading({compassHeading: 0}), 90)).toBe(90);
  });

  it('has no heading for readings that are not relative to north', () => {
    expect(headingOf(reading({absolute: false}), 0)).toBeNull();
  });
});

it('knows when the device is tilted too far', () => {
  expect(isTooTilted(reading({beta: 30}))).toBe(false);
  expect(isTooTilted(reading({beta: 80}))).toBe(true);
});

it('knows when the compass needs calibrating', () => {
  expect(needsCalibration(reading({compassAccuracy: 10}))).toBe(false);
  expect(needsCalibration(reading({compassAccuracy: -1}))).toBe(true);
  expect(needsCalibration(reading({compassAccuracy: 40}))).toBe(true);
  expect(needsCalibration(reading({}))).toBe(false);
});

it('names the nearest compass point', () => {
  expect(cardinalOf(0)).toBe('N');
  expect(cardinalOf(359)).toBe('N');
  expect(cardinalOf(44)).toBe('NE');
  expect(cardinalOf(200)).toBe('S');
  expect(cardinalOf(290)).toBe('W');
});

it('turns the short way round', () => {
  expect(turnBetween(350, 10)).toBe(20);
  expect(turnBetween(10, 350)).toBe(-20);
});

describe('HeadingSmoother', () => {
  it('averages across north without swinging through south', () => {
    const smoother = new HeadingSmoother(0.5);
    smoother.next(350);
    const {heading} = smoother.next(10);
    expect(Math.min(heading, 360 - heading)).toBeCloseTo(0, 0);
  });

  it('keeps turning the same way past north rather than unwinding', () => {
    const smoother = new HeadingSmoother(1);
    smoother.next(350);
    expect(smoother.next(10).rotation).toBeCloseTo(370);
  });
});
