/**
 * Compass headings from orientation readings, and smoothing them for display. No DOM.
 */
import type {OrientationReading} from '@lib/orientation';

import {normalizeDegrees, toDegrees, toRadians, upVector} from '@lib/orientation';

const CARDINALS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] as const;
export type Cardinal = (typeof CARDINALS)[number];

/**
 * Beyond this tilt from flat, the top of the device points too far up or down for a reliable heading.
 */
export const MAX_TILT_DEGREES = 65;

/**
 * Accuracy worse than this many degrees, or negative, means the compass needs calibrating.
 */
export const MAX_ACCURACY_DEGREES = 25;

/**
 * Degrees clockwise from magnetic north that the top of the screen points, or `null` if the reading isn't relative
 * to north. `screenAngle` turns the device's top into the screen's, which differ in landscape.
 *
 * Without Safari's own heading, it comes from `alpha`: the top of the device, projected onto the ground, points
 * `360 - alpha` degrees from north, however the device is tilted, as long as it isn't upside down.
 */
export function headingOf(reading: OrientationReading, screenAngle: number): number | null {
  const deviceHeading = reading.compassHeading ?? (reading.absolute ? 360 - reading.alpha : null);
  return deviceHeading === null ? null : normalizeDegrees(deviceHeading + screenAngle);
}

/**
 * Whether the device is tilted too far from flat for its top to give a heading.
 */
export function isTooTilted(reading: OrientationReading): boolean {
  return upVector(reading.beta, reading.gamma).z < Math.cos(toRadians(MAX_TILT_DEGREES));
}

export function needsCalibration(reading: OrientationReading): boolean {
  const accuracy = reading.compassAccuracy;
  return accuracy !== null && (accuracy < 0 || accuracy > MAX_ACCURACY_DEGREES);
}

/**
 * The nearest of the eight compass points.
 */
export function cardinalOf(heading: number): Cardinal {
  return CARDINALS[Math.round(normalizeDegrees(heading) / 45) % 8] ?? 'N';
}

/**
 * The shortest turn from one heading to another, in (-180, 180].
 */
export function turnBetween(from: number, to: number): number {
  const turn = normalizeDegrees(to - from);
  return turn > 180 ? turn - 360 : turn;
}

/**
 * Steadies a jittery heading. Headings are averaged as directions, so 359° and 1° average to 0°, not 180°. It also
 * keeps a rotation that never jumps from 359° to 0°, for turning the dial the short way round.
 */
export class HeadingSmoother {
  private x = 0;
  private y = 0;
  private heading: number | null = null;
  private rotation = 0;

  /**
   * How much each new reading counts, from 0 to 1. Higher responds faster but jitters more.
   */
  private readonly weight: number;

  constructor(weight = 0.25) {
    this.weight = weight;
  }

  next(heading: number): {heading: number; rotation: number} {
    const radians = toRadians(heading);
    if (this.heading === null) {
      this.x = Math.sin(radians);
      this.y = Math.cos(radians);
    } else {
      this.x += (Math.sin(radians) - this.x) * this.weight;
      this.y += (Math.cos(radians) - this.y) * this.weight;
    }

    const smoothed = normalizeDegrees(toDegrees(Math.atan2(this.x, this.y)));
    this.rotation = this.heading === null ? smoothed : this.rotation + turnBetween(this.heading, smoothed);
    this.heading = smoothed;
    return {heading: smoothed, rotation: this.rotation};
  }
}
