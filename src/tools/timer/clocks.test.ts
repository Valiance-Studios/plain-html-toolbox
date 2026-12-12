import {beforeEach, describe, expect, it} from 'vite-plus/test';
import {
  Countdown,
  lapSplits,
  MAX_DURATION_MS,
  parseCountdownState,
  parseStopwatchState,
  splitDuration,
  Stopwatch,
} from './clocks';

import {formatCountdown, formatStopwatch} from './format';

describe('Stopwatch', () => {
  let time: number;
  const now = (): number => time;

  beforeEach(() => {
    time = 1_000_000;
  });

  it('measures from timestamps, however rarely it is read', () => {
    const stopwatch = new Stopwatch(now);
    stopwatch.start();
    time += 90_500;
    expect(stopwatch.elapsed()).toBe(90_500);
  });

  it('keeps the time from earlier runs across a pause', () => {
    const stopwatch = new Stopwatch(now);
    stopwatch.start();
    time += 1000;
    stopwatch.pause();
    time += 5000;
    expect(stopwatch.elapsed()).toBe(1000);
    stopwatch.start();
    time += 250;
    expect(stopwatch.elapsed()).toBe(1250);
  });

  it('records laps only while running', () => {
    const stopwatch = new Stopwatch(now);
    stopwatch.lap();
    stopwatch.start();
    time += 1000;
    stopwatch.lap();
    time += 1500;
    stopwatch.lap();
    stopwatch.pause();
    stopwatch.lap();
    expect(stopwatch.laps()).toEqual([1000, 2500]);
    expect(lapSplits(stopwatch.laps())).toEqual([1000, 1500]);
  });

  it('restores a saved run that kept going while closed', () => {
    const running = new Stopwatch(now);
    running.start();
    time += 1000;
    const saved = parseStopwatchState(structuredClone(running.getState()));
    time += 60_000;
    expect(new Stopwatch(now, saved).elapsed()).toBe(61_000);
  });

  it("doesn't go below the earlier runs if the clock goes backwards", () => {
    const stopwatch = new Stopwatch(now, {startedAt: time, accumulatedMs: 500, laps: []});
    time -= 10_000;
    expect(stopwatch.elapsed()).toBe(500);
  });

  it('resets', () => {
    const stopwatch = new Stopwatch(now);
    stopwatch.start();
    time += 1000;
    stopwatch.lap();
    stopwatch.reset();
    expect(stopwatch.elapsed()).toBe(0);
    expect(stopwatch.isRunning()).toBe(false);
    expect(stopwatch.laps()).toEqual([]);
  });
});

describe('Countdown', () => {
  let time: number;
  const now = (): number => time;

  beforeEach(() => {
    time = 1_000_000;
  });

  it('counts down and finishes at zero', () => {
    const countdown = new Countdown(now, {durationMs: 3000, startedAt: null, accumulatedMs: 0});
    expect(countdown.status()).toBe('idle');
    countdown.start();
    expect(countdown.status()).toBe('running');
    expect(countdown.endsAt()).toBe(time + 3000);
    time += 2000;
    expect(countdown.remaining()).toBe(1000);
    time += 5000;
    expect(countdown.remaining()).toBe(0);
    expect(countdown.status()).toBe('done');
    expect(countdown.endsAt()).toBeNull();
  });

  it('pauses and resumes', () => {
    const countdown = new Countdown(now, {durationMs: 10_000, startedAt: null, accumulatedMs: 0});
    countdown.start();
    time += 4000;
    countdown.pause();
    time += 60_000;
    expect(countdown.status()).toBe('paused');
    expect(countdown.remaining()).toBe(6000);
    countdown.start();
    expect(countdown.endsAt()).toBe(time + 6000);
  });

  it('starts a finished countdown again from its full duration', () => {
    const countdown = new Countdown(now, {durationMs: 1000, startedAt: null, accumulatedMs: 0});
    countdown.start();
    time += 2000;
    countdown.start();
    expect(countdown.status()).toBe('running');
    expect(countdown.remaining()).toBe(1000);
  });

  it('sets its duration while idle, within its limits, and not while running', () => {
    const countdown = new Countdown(now);
    countdown.edit(-5);
    expect(countdown.getDuration()).toBe(0);
    countdown.edit(MAX_DURATION_MS + 1);
    expect(countdown.getDuration()).toBe(MAX_DURATION_MS);
    countdown.edit(2000);
    countdown.start();
    countdown.edit(9000);
    expect(countdown.getDuration()).toBe(2000);
  });

  describe('edited while paused', () => {
    let countdown: Countdown;

    beforeEach(() => {
      countdown = new Countdown(now, {durationMs: 10_000, startedAt: null, accumulatedMs: 0});
      countdown.start();
      time += 6000;
      countdown.pause();
    });

    it('adds time back against the original duration', () => {
      countdown.edit(8000);
      expect(countdown.status()).toBe('paused');
      expect(countdown.getDuration()).toBe(10_000);
      expect(countdown.remaining()).toBe(8000);
    });

    it('takes time off against the original duration', () => {
      countdown.edit(1000);
      expect(countdown.remaining()).toBe(1000);
      expect(countdown.getDuration()).toBe(10_000);
    });

    it('starts a new countdown when given more than the original duration', () => {
      countdown.edit(15_000);
      expect(countdown.status()).toBe('idle');
      expect(countdown.getDuration()).toBe(15_000);
      expect(countdown.remaining()).toBe(15_000);
    });

    it('measures every edit against the original, not the edit before it', () => {
      // Typing 4 over 6 passes through an empty field, then 40 on the way to 4.
      countdown.edit(0);
      countdown.edit(40_000);
      countdown.edit(4000);
      expect(countdown.status()).toBe('paused');
      expect(countdown.remaining()).toBe(4000);
      expect(countdown.getDuration()).toBe(10_000);
    });

    it('resumes from the edited time', () => {
      countdown.edit(8000);
      countdown.start();
      expect(countdown.endsAt()).toBe(time + 8000);
    });

    it('keeps measuring against the original after a reload', () => {
      const restored = new Countdown(now, structuredClone(countdown.getState()));
      restored.edit(9000);
      expect(restored.remaining()).toBe(9000);
      expect(restored.getDuration()).toBe(10_000);
    });
  });

  it('treats an edit to a finished countdown as a new duration', () => {
    const countdown = new Countdown(now, {durationMs: 1000, startedAt: null, accumulatedMs: 0});
    countdown.start();
    time += 2000;
    countdown.edit(500);
    expect(countdown.status()).toBe('idle');
    expect(countdown.getDuration()).toBe(500);
  });

  it("doesn't start with no duration", () => {
    const countdown = new Countdown(now, {durationMs: 0, startedAt: null, accumulatedMs: 0});
    countdown.start();
    expect(countdown.status()).toBe('idle');
  });
});

describe('Saved state', () => {
  it('rejects values that are not clocks', () => {
    expect(parseStopwatchState(undefined)).toBeUndefined();
    expect(parseStopwatchState({startedAt: 'x', accumulatedMs: 0, laps: []})).toBeUndefined();
    expect(parseStopwatchState({startedAt: null, accumulatedMs: 0, laps: [Number.NaN]})).toBeUndefined();
    expect(parseCountdownState({durationMs: -1, startedAt: null, accumulatedMs: 0})).toBeUndefined();
    expect(parseCountdownState({durationMs: 1000, startedAt: null})).toBeUndefined();
  });

  it('accepts saved clocks', () => {
    const countdown = {durationMs: 1000, startedAt: 5, accumulatedMs: 0};
    expect(parseCountdownState(countdown)).toEqual(countdown);
  });
});

describe('Formatting', () => {
  it('rounds a countdown up to the next second', () => {
    expect(splitDuration(59_001)).toEqual({hours: 0, minutes: 1, seconds: 0});
    expect(formatCountdown(1)).toBe('00:01');
    expect(formatCountdown(5 * 60_000)).toBe('05:00');
    expect(formatCountdown(3_723_000)).toBe('1:02:03');
  });

  it('rounds a stopwatch down to the hundredth', () => {
    expect(formatStopwatch(0)).toBe('00:00.00');
    expect(formatStopwatch(63_459)).toBe('01:03.45');
    expect(formatStopwatch(3_600_000)).toBe('1:00:00.00');
  });
});
