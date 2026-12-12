/**
 * Stand-ins for the shell's services in tests, since jsdom has no IndexedDB or file pickers.
 */
import type {FileAccess} from './files';
import type {ToolServices} from './toolbox';

import {createMemoryBackend} from './memoryBackend';

export type {MemoryBackend} from './memoryBackend';
export {createMemoryBackend} from './memoryBackend';

export function createUnusedFileAccess(): FileAccess {
  return {
    open: () => Promise.reject(new Error('Not expected in this test.')),
    save: () => Promise.reject(new Error('Not expected in this test.')),
  };
}

export function createTestServices(): ToolServices {
  return {storage: createMemoryBackend(), files: createUnusedFileAccess()};
}

/**
 * An orientation event, since jsdom has none: a plain event with the reading's properties, such as `beta`.
 */
export function orientationEvent(type: string, properties: Record<string, unknown>): Event {
  return Object.assign(new Event(type), properties);
}

/**
 * Makes the page look like it has orientation events, as phones do, or with `'none'`, like it has none. Returns a
 * function that undoes it. `requestPermission` makes it look like Safari on iOS, which asks first.
 */
export function stubOrientationEvents(requestPermission?: (() => Promise<PermissionState>) | 'none'): () => void {
  const target = window as unknown as Record<string, unknown>;
  const had = 'DeviceOrientationEvent' in target;
  const previous = target.DeviceOrientationEvent;
  if (requestPermission === 'none') {
    delete target.DeviceOrientationEvent;
  } else {
    target.DeviceOrientationEvent = Object.assign(class extends Event {}, requestPermission ? {requestPermission} : {});
  }
  return () => {
    if (had) {
      target.DeviceOrientationEvent = previous;
    } else {
      delete target.DeviceOrientationEvent;
    }
  };
}
