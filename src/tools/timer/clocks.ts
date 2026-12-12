/**
 * The timer's engines: a stopwatch, and a countdown built on it. They measure time from timestamps rather than by
 * counting ticks, so they stay accurate however rarely they're read, and their state is plain data that can be saved
 * and restored after the tool, or the page, is closed. No DOM.
 */

/**
 * The current time in milliseconds since the epoch, such as `Date.now`. Epoch time survives a reload, which
 * `performance.now()` doesn't.
 */
export type Now = () => number;

export interface StopwatchState {
  /**
   * When the current run started, or `null` while stopped.
   */
  readonly startedAt: number | null;

  /**
   * Time from earlier runs, before the last pause.
   */
  readonly accumulatedMs: number;

  /**
   * The total elapsed time at each lap, oldest first.
   */
  readonly laps: readonly number[];
}

export interface CountdownState {
  readonly durationMs: number;
  readonly startedAt: number | null;
  readonly accumulatedMs: number;
}

export type CountdownStatus = 'idle' | 'running' | 'paused' | 'done';

export const MAX_DURATION_MS = (99 * 3600 + 59 * 60 + 59) * 1000;

const EMPTY_STOPWATCH: StopwatchState = {startedAt: null, accumulatedMs: 0, laps: []};

const isFiniteNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

const isStartedAt = (value: unknown): value is number | null => value === null || isFiniteNumber(value);

/**
 * A saved stopwatch, or `undefined` if `value` isn't one, such as when nothing was saved.
 */
export function parseStopwatchState(value: unknown): StopwatchState | undefined {
  if (typeof value !== 'object' || value === null) {
    return undefined;
  }
  const {startedAt, accumulatedMs, laps} = value as Record<string, unknown>;
  if (!isStartedAt(startedAt) || !isFiniteNumber(accumulatedMs) || accumulatedMs < 0) {
    return undefined;
  }
  if (!Array.isArray(laps) || !laps.every(isFiniteNumber)) {
    return undefined;
  }

  return {startedAt, accumulatedMs, laps};
}

/**
 * A saved countdown, or `undefined` if `value` isn't one.
 */
export function parseCountdownState(value: unknown): CountdownState | undefined {
  if (typeof value !== 'object' || value === null) {
    return undefined;
  }
  const {durationMs, startedAt, accumulatedMs} = value as Record<string, unknown>;
  if (!isFiniteNumber(durationMs) || durationMs < 0 || durationMs > MAX_DURATION_MS) {
    return undefined;
  }
  if (!isStartedAt(startedAt) || !isFiniteNumber(accumulatedMs) || accumulatedMs < 0) {
    return undefined;
  }

  return {durationMs, startedAt, accumulatedMs};
}

export class Stopwatch {
  private readonly now: Now;
  private state: StopwatchState;

  constructor(now: Now, state: StopwatchState = EMPTY_STOPWATCH) {
    this.now = now;
    this.state = state;
  }

  getState(): StopwatchState {
    return this.state;
  }

  isRunning(): boolean {
    return this.state.startedAt !== null;
  }

  /**
   * Total running time. A clock set backwards during a run can't make it go below the time before that run.
   */
  elapsed(): number {
    const {startedAt, accumulatedMs} = this.state;
    if (startedAt === null) {
      return accumulatedMs;
    }

    return accumulatedMs + Math.max(0, this.now() - startedAt);
  }

  laps(): readonly number[] {
    return this.state.laps;
  }

  start(): void {
    if (!this.isRunning()) {
      this.state = {...this.state, startedAt: this.now()};
    }
  }

  pause(): void {
    if (this.isRunning()) {
      this.state = {...this.state, startedAt: null, accumulatedMs: this.elapsed()};
    }
  }

  /**
   * Records the elapsed time as a lap. Only while running, as on a real stopwatch.
   */
  lap(): void {
    if (this.isRunning()) {
      this.state = {...this.state, laps: [...this.state.laps, this.elapsed()]};
    }
  }

  reset(): void {
    this.state = EMPTY_STOPWATCH;
  }
}

/**
 * The time of each lap on its own, rather than the total at each, oldest first.
 */
export function lapSplits(laps: readonly number[]): number[] {
  return laps.map((total, index) => total - (laps[index - 1] ?? 0));
}

export class Countdown {
  private readonly now: Now;
  private durationMs: number;
  private stopwatch: Stopwatch;

  /**
   * The duration it was started with, while paused. Edits while paused are measured against it rather than against
   * each other, so passing through a smaller or larger value while typing doesn't change the result.
   */
  private startedDurationMs: number | null = null;

  constructor(now: Now, state: CountdownState = {durationMs: 5 * 60_000, startedAt: null, accumulatedMs: 0}) {
    this.now = now;
    this.durationMs = state.durationMs;
    this.stopwatch = new Stopwatch(now, {startedAt: state.startedAt, accumulatedMs: state.accumulatedMs, laps: []});
    if (this.status() === 'paused') {
      this.startedDurationMs = this.durationMs;
    }
  }

  getState(): CountdownState {
    const {startedAt, accumulatedMs} = this.stopwatch.getState();
    return {durationMs: this.durationMs, startedAt, accumulatedMs};
  }

  getDuration(): number {
    return this.durationMs;
  }

  remaining(): number {
    return Math.max(0, this.durationMs - this.stopwatch.elapsed());
  }

  status(): CountdownStatus {
    if (this.stopwatch.elapsed() === 0 && !this.stopwatch.isRunning()) {
      return 'idle';
    }
    if (this.remaining() === 0) {
      return 'done';
    }

    return this.stopwatch.isRunning() ? 'running' : 'paused';
  }

  /**
   * When the countdown reaches zero, in the same time as `now`, or `null` unless it's running.
   */
  endsAt(): number | null {
    return this.status() === 'running' ? this.now() + this.remaining() : null;
  }

  /**
   * Sets the time on the countdown while it isn't running. Idle or finished, it becomes the duration. Paused, it
   * becomes the time left, measured against the duration it was started with, so the countdown is partly done. A time
   * longer than that duration starts a new countdown of that length instead, and no time makes it idle.
   */
  edit(ms: number): void {
    const status = this.status();
    if (status === 'running') {
      return;
    }
    if (status === 'done') {
      this.reset();
    }
    const time = Math.min(MAX_DURATION_MS, Math.max(0, Math.round(ms)));
    const started = this.startedDurationMs;
    if (started === null || time === 0 || time > started) {
      this.stopwatch.reset();
      this.durationMs = time;
      return;
    }

    this.durationMs = started;
    this.stopwatch = new Stopwatch(this.now, {startedAt: null, accumulatedMs: started - time, laps: []});
  }

  /**
   * Starts or resumes. A finished countdown starts again from its full duration.
   */
  start(): void {
    if (this.status() === 'done') {
      this.stopwatch.reset();
    }
    if (this.durationMs > 0) {
      this.startedDurationMs = null;
      this.stopwatch.start();
    }
  }

  pause(): void {
    if (this.status() === 'running') {
      this.stopwatch.pause();
      this.startedDurationMs = this.durationMs;
    }
  }

  reset(): void {
    this.startedDurationMs = null;
    this.stopwatch.reset();
  }
}

/**
 * Splits milliseconds into whole hours, minutes, and seconds, rounding up, so a countdown shows 0:01 until it ends
 * rather than 0:00 for its last second.
 */
export function splitDuration(ms: number): {hours: number; minutes: number; seconds: number} {
  const totalSeconds = Math.ceil(ms / 1000);
  return {
    hours: Math.floor(totalSeconds / 3600),
    minutes: Math.floor((totalSeconds % 3600) / 60),
    seconds: totalSeconds % 60,
  };
}
