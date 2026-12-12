import type {OrientationReading} from '@lib/orientation';
import type {ToolStore} from '@shell/toolStore';
import type {LevelReading, Zero} from './tilt';

import {requireElement} from '@lib/dom';
import {screenAngle} from '@lib/orientation';
import {startOrientation} from '@tools/orientationStart';
import {isLevel, LevelMeter, NO_ZERO, parseZero, zeroFrom} from './tilt';

/**
 * Tilt that moves the bubble to the end of its vial.
 */
export const FULL_SCALE_DEGREES = 10;

export const STORE_KEYS = {zero: 'zero'} as const;

export const MESSAGES = {
  permission: {
    title: 'Use the level',
    message: "The level reads your device's motion sensors to measure tilt. Nothing leaves your device.",
  },
  unavailable: {
    title: 'No tilt sensor on this device',
    message: 'The level needs a phone or tablet with motion sensors. Laptops and desktops usually have none.',
  },
  level: 'Level',
  unsaved: "This device isn't keeping the zero, so it resets when you leave.",
} as const;

const formatAngle = new Intl.NumberFormat(undefined, {minimumFractionDigits: 1, maximumFractionDigits: 1});
const degrees = (value: number): string => `${formatAngle.format(Math.abs(value) < 0.05 ? 0 : value)}°`;

/**
 * The bubble level: a round vial lying on a surface, and a straight one standing on an edge.
 */
export class LevelUI {
  private readonly controller = new AbortController();
  private readonly store: ToolStore;
  private readonly meter = new LevelMeter();
  private readonly root: HTMLElement;
  private readonly vials: Record<LevelReading['mode'], HTMLElement>;
  private readonly angle: HTMLElement;
  private readonly axes: HTMLElement;
  private readonly state: HTMLElement;
  private readonly zeroButton: HTMLButtonElement;
  private readonly clearButton: HTMLButtonElement;
  private zero: Zero = NO_ZERO;
  private latest: OrientationReading | null = null;
  private reading: LevelReading | null = null;
  private frame = 0;

  constructor(root: HTMLElement, store: ToolStore) {
    this.root = root;
    this.store = store;
    this.vials = {
      surface: requireElement(root, '.level__vial--surface'),
      edge: requireElement(root, '.level__vial--edge'),
    };
    this.angle = requireElement(root, '.level__angle');
    this.axes = requireElement(root, '.level__axes');
    this.state = requireElement(root, '.level__state');
    this.zeroButton = requireElement(root, '[data-action="zero"]');
    this.clearButton = requireElement(root, '[data-action="clear-zero"]');

    const {signal} = this.controller;
    this.zeroButton.addEventListener('click', () => this.setZero(), {signal});
    this.clearButton.addEventListener('click', () => this.clearZero(), {signal});

    void this.loadZero();
    void startOrientation({
      kind: 'tilt',
      content: requireElement(root, '.level__content'),
      noticeHost: requireElement(root, '.level__notice'),
      permission: MESSAGES.permission,
      unavailable: MESSAGES.unavailable,
      signal,
      onReading: (reading) => this.receive(reading),
    });
  }

  destroy(): void {
    this.controller.abort();
    cancelAnimationFrame(this.frame);
  }

  private async loadZero(): Promise<void> {
    try {
      this.zero = parseZero(await this.store.get(STORE_KEYS.zero)) ?? NO_ZERO;
    } catch {
      // Without stored data, the level starts unzeroed.
    }
    this.clearButton.disabled = this.zero === NO_ZERO;
  }

  private setZero(): void {
    if (this.reading) {
      this.saveZero(zeroFrom(this.reading, this.zero));
    }
  }

  private clearZero(): void {
    this.saveZero(NO_ZERO);
  }

  private saveZero(zero: Zero): void {
    this.zero = zero;
    this.clearButton.disabled = zero === NO_ZERO;
    const write = zero === NO_ZERO ? this.store.delete(STORE_KEYS.zero) : this.store.set(STORE_KEYS.zero, zero);
    write.catch(() => {
      this.state.textContent = MESSAGES.unsaved;
    });
  }

  /**
   * Readings can arrive faster than frames, so only the latest is drawn, once per frame.
   */
  private receive(reading: OrientationReading): void {
    this.latest = reading;
    if (this.frame === 0) {
      this.frame = requestAnimationFrame(() => this.render());
    }
  }

  private render(): void {
    this.frame = 0;
    if (!this.latest) {
      return;
    }
    const reading = this.meter.next(this.latest.beta, this.latest.gamma, screenAngle(), this.zero);
    this.reading = reading;
    this.zeroButton.disabled = false;

    const level = isLevel(reading);
    this.root.classList.toggle('level--level', level);
    this.vials.surface.hidden = reading.mode !== 'surface';
    this.vials.edge.hidden = reading.mode !== 'edge';

    if (reading.mode === 'surface') {
      // The bubble floats to the higher side. Screen y grows downwards, so a higher top moves it up.
      this.setBubble(this.vials.surface, reading.x, -reading.y);
      this.angle.textContent = degrees(reading.tilt);
      this.axes.textContent = `X ${degrees(reading.x)} · Y ${degrees(reading.y)}`;
    } else {
      this.vials.edge.style.setProperty('--level-turn', `${-90 * reading.quarterTurns}deg`);
      this.setBubble(this.vials.edge, reading.angle, 0);
      this.angle.textContent = degrees(Math.abs(reading.angle));
      this.axes.textContent = '';
    }
    this.state.textContent = level ? MESSAGES.level : '';
  }

  /**
   * Moves a vial's bubble, as fractions of its travel from the centre, limited to the vial.
   */
  private setBubble(vial: HTMLElement, x: number, y: number): void {
    let fx = x / FULL_SCALE_DEGREES;
    let fy = y / FULL_SCALE_DEGREES;
    const length = Math.hypot(fx, fy);
    if (length > 1) {
      fx /= length;
      fy /= length;
    }
    vial.style.setProperty('--level-x', fx.toFixed(4));
    vial.style.setProperty('--level-y', fy.toFixed(4));
  }
}
