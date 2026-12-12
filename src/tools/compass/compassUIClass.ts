import type {OrientationReading} from '@lib/orientation';
import type {Cardinal} from './heading';

import {requireElement} from '@lib/dom';
import {screenAngle} from '@lib/orientation';
import {startOrientation} from '@tools/orientationStart';
import {cardinalOf, headingOf, HeadingSmoother, isTooTilted, needsCalibration} from './heading';

const SVG_NS = 'http://www.w3.org/2000/svg';

const DIRECTION_NAMES: Record<Cardinal, string> = {
  N: 'North',
  NE: 'Northeast',
  E: 'East',
  SE: 'Southeast',
  S: 'South',
  SW: 'Southwest',
  W: 'West',
  NW: 'Northwest',
};

export const MESSAGES = {
  permission: {
    title: 'Use the compass',
    message: "The compass reads your device's motion sensors to find north. Nothing leaves your device.",
  },
  unavailable: {
    title: 'No compass on this device',
    message: 'The compass needs a phone or tablet with a magnetic sensor. Laptops and desktops usually have none.',
  },
  tilted: 'Hold your device flat.',
  calibrate: 'The compass needs calibrating. Move your device in a figure eight.',
} as const;

/**
 * The compass: a dial that turns so its north points north, and the heading the top of the screen points.
 */
export class CompassUI {
  private readonly controller = new AbortController();
  private readonly smoother = new HeadingSmoother();
  private readonly card: SVGSVGElement;
  private readonly degrees: HTMLElement;
  private readonly direction: HTMLElement;
  private readonly hint: HTMLElement;
  private latest: OrientationReading | null = null;
  private frame = 0;

  constructor(root: HTMLElement) {
    this.card = requireElement(root, '.compass__card');
    this.degrees = requireElement(root, '.compass__degrees');
    this.direction = requireElement(root, '.compass__direction');
    this.hint = requireElement(root, '.compass__hint');
    drawCard(this.card);

    void startOrientation({
      kind: 'compass',
      content: requireElement(root, '.compass__content'),
      noticeHost: requireElement(root, '.compass__notice'),
      permission: MESSAGES.permission,
      unavailable: MESSAGES.unavailable,
      signal: this.controller.signal,
      onReading: (reading) => this.receive(reading),
    });
  }

  destroy(): void {
    this.controller.abort();
    cancelAnimationFrame(this.frame);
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
    const reading = this.latest;
    if (!reading) {
      return;
    }

    const tilted = isTooTilted(reading);
    const hint = tilted ? MESSAGES.tilted : needsCalibration(reading) ? MESSAGES.calibrate : '';
    this.hint.textContent = hint;
    this.hint.hidden = hint === '';

    const heading = headingOf(reading, screenAngle());
    if (heading === null || tilted) {
      return;
    }
    const smoothed = this.smoother.next(heading);
    const rounded = Math.round(smoothed.heading) % 360;
    const cardinal = cardinalOf(smoothed.heading);
    this.card.style.setProperty('--compass-rotation', `${-smoothed.rotation}deg`);
    this.degrees.textContent = `${rounded}° ${cardinal}`;
    this.direction.textContent = DIRECTION_NAMES[cardinal];
  }
}

/**
 * Ticks every 5°, longer every 30°, the cardinal letters, and the degrees between them.
 */
function drawCard(card: SVGSVGElement): void {
  const ticks = requireElement(card, '.compass__ticks');
  const labels = requireElement(card, '.compass__labels');

  for (let degrees = 0; degrees < 360; degrees += 5) {
    const major = degrees % 30 === 0;
    const tick = document.createElementNS(SVG_NS, 'line');
    tick.setAttribute('y1', '-94');
    tick.setAttribute('y2', major ? '-82' : '-88');
    tick.setAttribute('transform', `rotate(${degrees})`);
    tick.classList.add('compass__tick');
    if (major) {
      tick.classList.add('compass__tick--major');
    }
    ticks.append(tick);
  }

  for (let degrees = 0; degrees < 360; degrees += 30) {
    const cardinal = ['N', 'E', 'S', 'W'][degrees / 90];
    const label = document.createElementNS(SVG_NS, 'text');
    label.textContent = degrees % 90 === 0 && cardinal ? cardinal : String(degrees);
    label.setAttribute('y', degrees % 90 === 0 ? '-62' : '-66');
    label.setAttribute('transform', `rotate(${degrees})`);
    label.classList.add('compass__label');
    if (degrees % 90 === 0) {
      label.classList.add('compass__label--cardinal');
    }
    if (degrees === 0) {
      label.classList.add('compass__label--north');
    }
    labels.append(label);
  }
}
