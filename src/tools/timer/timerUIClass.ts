import type {ToolStore} from '@shell/toolStore';
import type {Alarm} from './alarm';
import type {Now} from './clocks';

import {requireElement} from '@lib/dom';
import {isOneOf} from '@lib/guards';
import {createAlarm} from './alarm';
import {Countdown, lapSplits, parseCountdownState, parseStopwatchState, splitDuration, Stopwatch} from './clocks';
import {formatCountdown, formatStopwatch} from './format';
import {ScreenWakeLock} from './wakeLock';

export const TIMER_MODES = ['countdown', 'stopwatch'] as const;
export type TimerMode = (typeof TIMER_MODES)[number];

export const STORE_KEYS = {mode: 'mode', countdown: 'countdown', stopwatch: 'stopwatch'} as const;

export const MESSAGES = {
  done: "Time's up.",
  unsaved: "This device isn't keeping the timer, so it resets when you leave.",
} as const;

/**
 * A buzz, pause, buzz on phones that can vibrate.
 */
const VIBRATION = [400, 200, 400, 200, 400];

const DURATION_UNITS = ['hours', 'minutes', 'seconds'] as const;
type DurationUnit = (typeof DURATION_UNITS)[number];

const UNIT_MS: Record<DurationUnit, number> = {hours: 3_600_000, minutes: 60_000, seconds: 1000};
const UNIT_MAX: Record<DurationUnit, number> = {hours: 99, minutes: 59, seconds: 59};

export interface TimerDependencies {
  readonly now: Now;
  readonly alarm: Alarm;
}

/**
 * The timer and stopwatch: turns presses and keys into `Countdown` and `Stopwatch` calls, renders them each frame
 * while either runs, saves them as they change, and keeps the screen on while they run. They run independently, so
 * switching mode only changes which one shows.
 */
export class TimerUI {
  private readonly controller = new AbortController();
  private readonly root: HTMLElement;
  private readonly store: ToolStore;
  private readonly now: Now;
  private readonly alarm: Alarm;
  private readonly wakeLock: ScreenWakeLock;

  private countdown: Countdown;
  private stopwatch: Stopwatch;
  private mode: TimerMode = 'countdown';
  private loaded = false;
  private announcedDone = false;
  private frame = 0;

  private readonly views: Record<TimerMode, HTMLElement>;
  private readonly modeInputs: HTMLInputElement[];
  private readonly ring: HTMLProgressElement;
  private readonly countdownDisplay: HTMLElement;
  private readonly durationFields: HTMLElement;
  private readonly durationInputs: Record<DurationUnit, HTMLInputElement>;
  private readonly presets: HTMLButtonElement[];
  private readonly stopwatchDisplay: HTMLElement;
  private readonly laps: HTMLOListElement;
  private readonly lapTemplate: HTMLTemplateElement;
  private readonly status: HTMLElement;
  private readonly buttons: Record<keyof TimerUI['actions'], HTMLButtonElement>;

  /**
   * What each `data-action` button does.
   */
  private readonly actions = {
    'countdown-toggle': () => this.toggleCountdown(),
    'countdown-reset': () => this.resetCountdown(),
    'stopwatch-toggle': () => this.toggleStopwatch(),
    'stopwatch-lap-reset': () => (this.stopwatch.isRunning() ? this.lap() : this.resetStopwatch()),
  };

  constructor(
    root: HTMLElement,
    store: ToolStore,
    dependencies: TimerDependencies = {now: Date.now, alarm: createAlarm()},
  ) {
    this.root = root;
    this.store = store;
    this.now = dependencies.now;
    this.alarm = dependencies.alarm;
    this.countdown = new Countdown(this.now);
    this.stopwatch = new Stopwatch(this.now);
    this.wakeLock = new ScreenWakeLock(this.controller.signal);

    this.views = {
      countdown: requireElement(root, '.timer__view--countdown'),
      stopwatch: requireElement(root, '.timer__view--stopwatch'),
    };
    this.modeInputs = [...root.querySelectorAll<HTMLInputElement>('.timer__mode-input')];
    this.ring = requireElement(root, '.timer__ring');
    this.countdownDisplay = requireElement(root, '.timer__display--countdown');
    this.durationFields = requireElement(root, '.timer__duration');
    this.durationInputs = {
      hours: requireElement(root, '[data-unit="hours"]'),
      minutes: requireElement(root, '[data-unit="minutes"]'),
      seconds: requireElement(root, '[data-unit="seconds"]'),
    };
    this.presets = [...root.querySelectorAll<HTMLButtonElement>('.timer__preset')];
    this.stopwatchDisplay = requireElement(root, '.timer__display--stopwatch');
    this.laps = requireElement(root, '.timer__laps');
    this.lapTemplate = requireElement(root, '.timer__lap-template');
    this.status = requireElement(root, '.timer__status');
    this.buttons = {
      'countdown-toggle': requireElement(root, '[data-action="countdown-toggle"]'),
      'countdown-reset': requireElement(root, '[data-action="countdown-reset"]'),
      'stopwatch-toggle': requireElement(root, '[data-action="stopwatch-toggle"]'),
      'stopwatch-lap-reset': requireElement(root, '[data-action="stopwatch-lap-reset"]'),
    };

    this.root.inert = true;
    this.listen();
    void this.load();
  }

  getMode(): TimerMode {
    return this.mode;
  }

  setMode(mode: TimerMode): void {
    this.mode = mode;
    this.showMode();
    this.save(STORE_KEYS.mode, mode);
  }

  destroy(): void {
    this.controller.abort();
    cancelAnimationFrame(this.frame);
    this.alarm.dispose();
  }

  private async load(): Promise<void> {
    let mode: unknown;
    let countdown: unknown;
    let stopwatch: unknown;
    try {
      [mode, countdown, stopwatch] = await Promise.all([
        this.store.get(STORE_KEYS.mode),
        this.store.get(STORE_KEYS.countdown),
        this.store.get(STORE_KEYS.stopwatch),
      ]);
    } catch {
      this.showStatus(MESSAGES.unsaved);
    }
    if (this.controller.signal.aborted) {
      return;
    }

    this.countdown = new Countdown(this.now, parseCountdownState(countdown));
    this.stopwatch = new Stopwatch(this.now, parseStopwatchState(stopwatch));
    // A countdown that ended while the tool was closed has nothing left to announce or ring.
    this.announcedDone = this.countdown.status() === 'done';
    if (isOneOf(TIMER_MODES, mode)) {
      this.mode = mode;
    }
    this.showMode();

    // The alarm can sound only if the page has been pressed, such as on the link that opened the tool.
    if (this.countdown.status() === 'running' && navigator.userActivation?.hasBeenActive) {
      this.alarm.set(this.countdown.remaining());
    }

    this.writeDurationInputs();
    this.renderLaps();
    this.loaded = true;
    this.root.inert = false;
    this.update();
  }

  private showMode(): void {
    for (const input of this.modeInputs) {
      input.checked = input.value === this.mode;
    }
    for (const [mode, view] of Object.entries(this.views)) {
      view.hidden = mode !== this.mode;
    }
  }

  private listen(): void {
    const {signal} = this.controller;

    this.root.addEventListener(
      'click',
      (event) => {
        const target = event.target as Element;
        const button = target.closest<HTMLButtonElement>('[data-action]');
        const action = button?.dataset.action;
        if (action && action in this.actions) {
          this.actions[action as keyof TimerUI['actions']]();
          return;
        }
        const preset = target.closest<HTMLButtonElement>('[data-minutes]');
        if (preset) {
          this.choosePreset(Number(preset.dataset.minutes));
        }
      },
      {signal},
    );

    this.root.addEventListener(
      'change',
      (event) => {
        const target = event.target as HTMLInputElement;
        if (target.classList.contains('timer__mode-input') && isOneOf(TIMER_MODES, target.value)) {
          this.setMode(target.value);
        } else if (target.classList.contains('timer__number')) {
          this.readDurationInputs();
          this.writeDurationInputs();
        }
      },
      {signal},
    );

    this.root.addEventListener(
      'input',
      (event) => {
        if ((event.target as Element).classList.contains('timer__number')) {
          this.readDurationInputs();
        }
      },
      {signal},
    );

    window.addEventListener('keydown', (event) => this.handleKey(event), {signal});
  }

  private handleKey(event: KeyboardEvent): void {
    if (!this.loaded || event.defaultPrevented || event.repeat || event.metaKey || event.ctrlKey || event.altKey) {
      return;
    }
    // Keys typed into a field, or pressing a focused control, belong to that control.
    if ((event.target as Element | null)?.closest?.('input, button, select, textarea, [contenteditable]')) {
      return;
    }

    const key = event.key.toLowerCase();
    if (key === ' ') {
      event.preventDefault();
      this.actions[`${this.mode}-toggle`]();
    } else if (key === 'r') {
      if (this.mode === 'countdown') {
        this.resetCountdown();
      } else {
        this.resetStopwatch();
      }
    } else if (key === 'l' && this.mode === 'stopwatch') {
      this.lap();
    }
  }

  private toggleCountdown(): void {
    this.alarm.unlock();
    if (this.countdown.status() === 'running') {
      this.countdown.pause();
      this.alarm.cancel();
      this.writeDurationInputs();
    } else {
      this.countdown.start();
      this.announcedDone = false;
      this.alarm.set(this.countdown.remaining());
      this.showStatus('');
    }
    this.save(STORE_KEYS.countdown, this.countdown.getState());
    this.update();
  }

  private resetCountdown(): void {
    this.countdown.reset();
    this.writeDurationInputs();
    this.alarm.cancel();
    this.announcedDone = false;
    this.showStatus('');
    this.save(STORE_KEYS.countdown, this.countdown.getState());
    this.update();
  }

  private choosePreset(minutes: number): void {
    this.editCountdown(minutes * UNIT_MS.minutes);
    this.writeDurationInputs();
  }

  private readDurationInputs(): void {
    let ms = 0;
    for (const unit of DURATION_UNITS) {
      const value = Math.trunc(this.durationInputs[unit].valueAsNumber);
      ms += Math.min(UNIT_MAX[unit], Math.max(0, Number.isNaN(value) ? 0 : value)) * UNIT_MS[unit];
    }
    this.editCountdown(ms);
  }

  /**
   * Sets the time on a countdown that isn't running: the duration, or while paused, the time left. See
   * `Countdown.edit`. A finished countdown is reset first, so its alarm and message go.
   */
  private editCountdown(ms: number): void {
    if (this.countdown.status() === 'done') {
      this.resetCountdown();
    }
    this.countdown.edit(ms);
    this.save(STORE_KEYS.countdown, this.countdown.getState());
    this.update();
  }

  /**
   * Fills the fields with the duration, or while paused, the time left.
   */
  private writeDurationInputs(): void {
    const paused = this.countdown.status() === 'paused';
    const parts = splitDuration(paused ? this.countdown.remaining() : this.countdown.getDuration());
    for (const unit of DURATION_UNITS) {
      this.durationInputs[unit].value = String(parts[unit]);
    }
  }

  private toggleStopwatch(): void {
    if (this.stopwatch.isRunning()) {
      this.stopwatch.pause();
    } else {
      this.stopwatch.start();
    }
    this.save(STORE_KEYS.stopwatch, this.stopwatch.getState());
    this.update();
  }

  private lap(): void {
    if (!this.stopwatch.isRunning()) {
      return;
    }
    this.stopwatch.lap();
    this.save(STORE_KEYS.stopwatch, this.stopwatch.getState());
    this.renderLaps();
    this.update();
  }

  private resetStopwatch(): void {
    this.stopwatch.reset();
    this.save(STORE_KEYS.stopwatch, this.stopwatch.getState());
    this.renderLaps();
    this.update();
  }

  /**
   * Renders now, and keeps rendering each frame while either clock runs. Frames stop while the page is hidden, and
   * pick up where the time has got to when it's shown again.
   */
  private update(): void {
    cancelAnimationFrame(this.frame);
    this.render();

    const countdownRunning = this.countdown.status() === 'running';
    const running = countdownRunning || this.stopwatch.isRunning();
    this.wakeLock.hold(running);
    if (running) {
      this.frame = requestAnimationFrame(() => this.update());
    }
  }

  private render(): void {
    const status = this.countdown.status();
    if (status === 'done' && !this.announcedDone) {
      this.announcedDone = true;
      this.showStatus(MESSAGES.done);
      navigator.vibrate?.(VIBRATION);
    }

    const remaining = this.countdown.remaining();
    const duration = this.countdown.getDuration();
    // The fields can be edited whenever the countdown isn't running, and the display shows it running or finished.
    const editable = status === 'idle' || status === 'paused';
    setText(this.countdownDisplay, formatCountdown(remaining));
    this.countdownDisplay.hidden = editable;
    this.durationFields.hidden = !editable;
    this.root.classList.toggle('timer--done', status === 'done');

    const fraction = status === 'idle' || duration === 0 ? 1 : remaining / duration;
    this.ring.value = fraction;
    this.ring.style.setProperty('--timer-progress', String(fraction));
    this.ring.setAttribute('aria-valuetext', formatCountdown(remaining));

    setText(
      this.buttons['countdown-toggle'],
      {idle: 'Start', running: 'Pause', paused: 'Resume', done: 'Restart'}[status],
    );
    this.buttons['countdown-toggle'].disabled = duration === 0;
    this.buttons['countdown-reset'].disabled = status === 'idle';
    for (const preset of this.presets) {
      preset.disabled = status === 'running';
    }

    const elapsed = this.stopwatch.elapsed();
    const stopwatchRunning = this.stopwatch.isRunning();
    setText(this.stopwatchDisplay, formatStopwatch(elapsed));
    setText(this.buttons['stopwatch-toggle'], stopwatchRunning ? 'Pause' : elapsed > 0 ? 'Resume' : 'Start');
    setText(this.buttons['stopwatch-lap-reset'], stopwatchRunning ? 'Lap' : 'Reset');
    this.buttons['stopwatch-lap-reset'].disabled = !stopwatchRunning && elapsed === 0;
  }

  /**
   * Newest first, as `<ol reversed>` numbers them.
   */
  private renderLaps(): void {
    const totals = this.stopwatch.laps();
    const splits = lapSplits(totals);
    const items = totals.map((total, index) => {
      const item = (this.lapTemplate.content.cloneNode(true) as DocumentFragment).firstElementChild as HTMLElement;
      requireElement(item, '.timer__lap-name').textContent = `Lap ${index + 1}`;
      requireElement(item, '.timer__lap-split').textContent = formatStopwatch(splits[index] ?? 0);
      requireElement(item, '.timer__lap-total').textContent = formatStopwatch(total);
      return item;
    });
    this.laps.replaceChildren(...items.reverse());
    this.laps.hidden = items.length === 0;
  }

  private save(key: string, value: unknown): void {
    if (!this.loaded) {
      return;
    }
    this.store.set(key, value).catch(() => this.showStatus(MESSAGES.unsaved));
  }

  private showStatus(message: string): void {
    this.status.textContent = message;
  }
}

/**
 * Changes text only when it differs, so frames that don't change a value don't touch the DOM.
 */
function setText(element: HTMLElement, text: string): void {
  if (element.textContent !== text) {
    element.textContent = text;
  }
}
