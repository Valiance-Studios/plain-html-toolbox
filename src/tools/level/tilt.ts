/**
 * The level's geometry: how far the device is from level, lying on a surface or standing on an edge. No DOM.
 */
import type {Vector} from '@lib/orientation';

import {toDegrees, toScreenAxes, upVector} from '@lib/orientation';

export type LevelMode = 'surface' | 'edge';

export interface SurfaceReading {
  readonly mode: 'surface';

  /**
   * Degrees the right edge of the screen is above the left, and the top above the bottom.
   */
  readonly x: number;
  readonly y: number;

  /**
   * Degrees from flat, in any direction.
   */
  readonly tilt: number;
}

export interface EdgeReading {
  readonly mode: 'edge';

  /**
   * Which edge of the screen is nearest the ground, as quarter turns anticlockwise from the bottom edge, so the
   * vial can lie along it.
   */
  readonly quarterTurns: number;

  /**
   * Degrees from level along that edge. Positive means the end to the right, looking at the screen with that edge
   * at the bottom, is higher.
   */
  readonly angle: number;
}

export type LevelReading = SurfaceReading | EdgeReading;

export interface Zero {
  readonly x: number;
  readonly y: number;
  readonly angle: number;
}

export const NO_ZERO: Zero = {x: 0, y: 0, angle: 0};

/**
 * Within this many degrees counts as level.
 */
export const LEVEL_TOLERANCE_DEGREES = 0.5;

/**
 * The surface level switches to the edge level beyond this tilt from flat, and back below the lower one, so it
 * doesn't flicker between them near the boundary.
 */
const TO_EDGE_DEGREES = 55;
const TO_SURFACE_DEGREES = 45;

const asinDegrees = (value: number): number => toDegrees(Math.asin(Math.max(-1, Math.min(1, value))));

/**
 * Turns orientation readings into level readings, smoothing out jitter and choosing the mode by how the device is
 * held.
 */
export class LevelMeter {
  private up: Vector | null = null;
  private mode: LevelMode = 'surface';
  /**
   * How much each new reading counts, from 0 to 1.
   */
  private readonly weight: number;

  constructor(weight = 0.2) {
    this.weight = weight;
  }

  next(beta: number, gamma: number, screenAngle: number, zero: Zero = NO_ZERO): LevelReading {
    this.up = smooth(this.up, toScreenAxes(upVector(beta, gamma), screenAngle), this.weight);
    const up = this.up;

    const tilt = toDegrees(Math.acos(Math.max(-1, Math.min(1, Math.abs(up.z)))));
    if (this.mode === 'surface' && tilt > TO_EDGE_DEGREES) {
      this.mode = 'edge';
    } else if (this.mode === 'edge' && tilt < TO_SURFACE_DEGREES) {
      this.mode = 'surface';
    }

    if (this.mode === 'surface') {
      const x = asinDegrees(up.x) - zero.x;
      const y = asinDegrees(up.y) - zero.y;
      return {mode: 'surface', x, y, tilt: Math.hypot(x, y)};
    }

    // The direction of up across the screen, from its top edge towards its right edge.
    const across = toDegrees(Math.atan2(up.x, up.y));
    const quarterTurns = ((Math.round(across / 90) % 4) + 4) % 4;
    const fromEdge = across - Math.round(across / 90) * 90;
    return {mode: 'edge', quarterTurns, angle: fromEdge - zero.angle};
  }
}

/**
 * A zero that makes the current reading read level, such as for a phone that rocks on its camera bump. It keeps the
 * other mode's zero.
 */
export function zeroFrom(reading: LevelReading, zero: Zero): Zero {
  return reading.mode === 'surface'
    ? {...zero, x: zero.x + reading.x, y: zero.y + reading.y}
    : {...zero, angle: zero.angle + reading.angle};
}

export function isLevel(reading: LevelReading): boolean {
  return reading.mode === 'surface'
    ? reading.tilt <= LEVEL_TOLERANCE_DEGREES
    : Math.abs(reading.angle) <= LEVEL_TOLERANCE_DEGREES;
}

export function parseZero(value: unknown): Zero | undefined {
  if (typeof value !== 'object' || value === null) {
    return undefined;
  }
  const {x, y, angle} = value as Record<string, unknown>;
  const valid = [x, y, angle].every((n) => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) <= 45);
  return valid ? {x: x as number, y: y as number, angle: angle as number} : undefined;
}

function smooth(previous: Vector | null, next: Vector, weight: number): Vector {
  if (!previous) {
    return next;
  }
  const x = previous.x + (next.x - previous.x) * weight;
  const y = previous.y + (next.y - previous.y) * weight;
  const z = previous.z + (next.z - previous.z) * weight;
  const length = Math.hypot(x, y, z) || 1;
  return {x: x / length, y: y / length, z: z / length};
}
