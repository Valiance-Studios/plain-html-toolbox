/**
 * The device's orientation sensor, for tools such as the compass and the level, and the geometry they share. Browsers
 * report orientation as three angles, `alpha`, `beta`, and `gamma`, in degrees, rotating the device from lying flat,
 * screen up, with its top towards north. See https://www.w3.org/TR/orientation-event/.
 */

export interface OrientationReading {
  readonly alpha: number;
  readonly beta: number;
  readonly gamma: number;

  /**
   * Degrees clockwise from magnetic north that the top of the device points, where the browser works it out itself,
   * as Safari on iOS does. Otherwise `null`, and `alpha` is relative to north only if `absolute` is true.
   */
  readonly compassHeading: number | null;

  /**
   * How far off `compassHeading` may be, in degrees, or `null` if unknown. Negative means it isn't calibrated.
   */
  readonly compassAccuracy: number | null;
  readonly absolute: boolean;
}

/**
 * What Safari on iOS adds to the standard event.
 */
interface WebKitDeviceOrientationEvent extends DeviceOrientationEvent {
  readonly webkitCompassHeading?: number;
  readonly webkitCompassAccuracy?: number;
}

/**
 * Safari on iOS only gives a page orientation after asking the user, which it does only during a press.
 */
interface PermissionRequestingConstructor {
  requestPermission?: () => Promise<PermissionState>;
}

export type OrientationKind = 'compass' | 'tilt';

/**
 * How long to wait for the first useful reading before deciding the device has no such sensor. Desktop browsers
 * send one reading of all `null`s, or none at all.
 */
export const SENSOR_TIMEOUT_MS = 1500;

export function hasOrientationEvents(): boolean {
  return typeof window !== 'undefined' && 'DeviceOrientationEvent' in window;
}

/**
 * Whether the browser needs a press to ask for access, as Safari on iOS does.
 */
export function needsOrientationPermission(): boolean {
  return (
    hasOrientationEvents() &&
    typeof (DeviceOrientationEvent as PermissionRequestingConstructor).requestPermission === 'function'
  );
}

/**
 * Asks for access, where the browser needs to. Call it while handling a press. Resolves `true` if access is granted
 * or isn't needed.
 */
export async function requestOrientationPermission(): Promise<boolean> {
  const request = hasOrientationEvents()
    ? (DeviceOrientationEvent as PermissionRequestingConstructor).requestPermission
    : undefined;
  if (!request) {
    return true;
  }
  try {
    return (await request.call(DeviceOrientationEvent)) === 'granted';
  } catch {
    return false;
  }
}

export interface OrientationWatch {
  /**
   * Called with each useful reading.
   */
  onReading(reading: OrientationReading): void;

  /**
   * Called once if no useful reading arrives in time, such as on a laptop.
   */
  onUnavailable(): void;
}

/**
 * Listens for readings until `signal` aborts. A `compass` watch wants readings relative to north, and a `tilt` watch
 * wants only `beta` and `gamma`.
 */
export function watchOrientation(kind: OrientationKind, watch: OrientationWatch, signal: AbortSignal): void {
  if (!hasOrientationEvents()) {
    watch.onUnavailable();
    return;
  }

  let received = false;
  const timeout = setTimeout(() => {
    if (!received && !signal.aborted) {
      watch.onUnavailable();
    }
  }, SENSOR_TIMEOUT_MS);
  signal.addEventListener('abort', () => clearTimeout(timeout));

  const handle = (event: Event): void => {
    const reading = readEvent(event as WebKitDeviceOrientationEvent);
    if (!reading || (kind === 'compass' && !hasHeading(reading))) {
      return;
    }
    received = true;
    watch.onReading(reading);
  };

  // Chrome on Android sends readings relative to north as their own event, and relative to where the page started
  // as `deviceorientation`. Safari on iOS adds a compass heading to `deviceorientation`.
  const useAbsoluteEvent = kind === 'compass' && 'ondeviceorientationabsolute' in window;
  window.addEventListener(useAbsoluteEvent ? 'deviceorientationabsolute' : 'deviceorientation', handle, {signal});
}

function readEvent(event: WebKitDeviceOrientationEvent): OrientationReading | null {
  const {alpha, beta, gamma} = event;
  if (beta === null || gamma === null || beta === undefined || gamma === undefined) {
    return null;
  }
  const heading = event.webkitCompassHeading;
  const accuracy = event.webkitCompassAccuracy;

  return {
    alpha: alpha ?? 0,
    beta,
    gamma,
    compassHeading: typeof heading === 'number' && Number.isFinite(heading) ? heading : null,
    compassAccuracy: typeof accuracy === 'number' && Number.isFinite(accuracy) ? accuracy : null,
    absolute: event.absolute === true && alpha !== null,
  };
}

function hasHeading(reading: OrientationReading): boolean {
  return reading.compassHeading !== null || reading.absolute;
}

/**
 * How far the screen is turned from the device's natural orientation, in degrees anticlockwise, such as 90 for a
 * phone turned on its side with its top to the left.
 */
export function screenAngle(): number {
  return screen.orientation?.angle ?? 0;
}

export const toRadians = (degrees: number): number => (degrees * Math.PI) / 180;
export const toDegrees = (radians: number): number => (radians * 180) / Math.PI;

/**
 * An angle in [0, 360).
 */
export function normalizeDegrees(degrees: number): number {
  return ((degrees % 360) + 360) % 360;
}

export interface Vector {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/**
 * Which way is up, as a unit vector in the device's own axes: x towards its right edge, y towards its top, and z out
 * of its screen. It's the third row of the rotation matrix the three angles describe, so `alpha` doesn't affect it.
 */
export function upVector(beta: number, gamma: number): Vector {
  const b = toRadians(beta);
  const g = toRadians(gamma);
  return {x: -Math.cos(b) * Math.sin(g), y: Math.sin(b), z: Math.cos(b) * Math.cos(g)};
}

/**
 * A vector in the device's axes turned into the screen's, which differ when the screen has rotated to landscape.
 */
export function toScreenAxes(vector: Vector, angle: number): Vector {
  const a = toRadians(angle);
  return {
    x: vector.x * Math.cos(a) - vector.y * Math.sin(a),
    y: vector.x * Math.sin(a) + vector.y * Math.cos(a),
    z: vector.z,
  };
}
