import type {OrientationReading} from './orientation';

import {afterEach, beforeEach, describe, expect, it, vi} from 'vite-plus/test';
import {
  needsOrientationPermission,
  normalizeDegrees,
  requestOrientationPermission,
  SENSOR_TIMEOUT_MS,
  toScreenAxes,
  upVector,
  watchOrientation,
} from './orientation';

/**
 * jsdom has no orientation events, so tests send plain events with the readings' properties.
 */
function orientationEvent(type: string, properties: Record<string, unknown>): Event {
  return Object.assign(new Event(type), properties);
}

describe('upVector', () => {
  it('points out of the screen when the device lies flat', () => {
    const up = upVector(0, 0);
    expect(up.x).toBeCloseTo(0);
    expect(up.y).toBeCloseTo(0);
    expect(up.z).toBeCloseTo(1);
  });

  it('points to the top when the device stands upright', () => {
    expect(upVector(90, 0).y).toBeCloseTo(1);
  });

  it('points to the left edge when the right edge dips', () => {
    expect(upVector(0, 30).x).toBeCloseTo(-0.5);
  });
});

describe('toScreenAxes', () => {
  it("turns the device's right edge into the screen's top in landscape with the top to the left", () => {
    const screen = toScreenAxes({x: 1, y: 0, z: 0}, 90);
    expect(screen.x).toBeCloseTo(0);
    expect(screen.y).toBeCloseTo(1);
  });
});

it('normalizes angles into [0, 360)', () => {
  expect(normalizeDegrees(-90)).toBe(270);
  expect(normalizeDegrees(720)).toBe(0);
});

describe('the sensor', () => {
  let controller: AbortController;

  beforeEach(() => {
    vi.useFakeTimers();
    controller = new AbortController();
    vi.stubGlobal('DeviceOrientationEvent', class extends Event {});
  });

  afterEach(() => {
    controller.abort();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('says it is unavailable if no useful reading arrives', () => {
    const onUnavailable = vi.fn<() => void>();
    watchOrientation(
      'tilt',
      {onReading: vi.fn<(reading: OrientationReading) => void>(), onUnavailable},
      controller.signal,
    );
    window.dispatchEvent(orientationEvent('deviceorientation', {alpha: null, beta: null, gamma: null}));
    vi.advanceTimersByTime(SENSOR_TIMEOUT_MS);
    expect(onUnavailable).toHaveBeenCalledOnce();
  });

  it('passes on tilt readings', () => {
    const onReading = vi.fn<(reading: OrientationReading) => void>();
    const onUnavailable = vi.fn<() => void>();
    watchOrientation('tilt', {onReading, onUnavailable}, controller.signal);
    window.dispatchEvent(orientationEvent('deviceorientation', {alpha: 10, beta: 20, gamma: 30, absolute: false}));
    vi.advanceTimersByTime(SENSOR_TIMEOUT_MS);
    expect(onReading).toHaveBeenCalledWith(expect.objectContaining({beta: 20, gamma: 30, absolute: false}));
    expect(onUnavailable).not.toHaveBeenCalled();
  });

  it('ignores readings that are not relative to north, for a compass', () => {
    const onReading = vi.fn<(reading: OrientationReading) => void>();
    watchOrientation('compass', {onReading, onUnavailable: vi.fn<() => void>()}, controller.signal);
    window.dispatchEvent(orientationEvent('deviceorientation', {alpha: 10, beta: 0, gamma: 0, absolute: false}));
    expect(onReading).not.toHaveBeenCalled();
    window.dispatchEvent(
      orientationEvent('deviceorientation', {alpha: 10, beta: 0, gamma: 0, webkitCompassHeading: 42}),
    );
    expect(onReading).toHaveBeenCalledWith(expect.objectContaining({compassHeading: 42}));
  });

  it('stops listening when aborted', () => {
    const onReading = vi.fn<(reading: OrientationReading) => void>();
    watchOrientation('tilt', {onReading, onUnavailable: vi.fn<() => void>()}, controller.signal);
    controller.abort();
    window.dispatchEvent(orientationEvent('deviceorientation', {alpha: 0, beta: 1, gamma: 1}));
    expect(onReading).not.toHaveBeenCalled();
  });

  it('asks for access only where the browser needs it', async () => {
    expect(needsOrientationPermission()).toBe(false);
    expect(await requestOrientationPermission()).toBe(true);

    vi.stubGlobal(
      'DeviceOrientationEvent',
      Object.assign(class extends Event {}, {requestPermission: () => Promise.resolve('denied')}),
    );
    expect(needsOrientationPermission()).toBe(true);
    expect(await requestOrientationPermission()).toBe(false);
  });
});
