import type {StorageBackend} from './toolStore';

export interface MemoryBackend extends StorageBackend {
  /**
   * Every stored record, keyed `scope:key`.
   */
  readonly records: Map<string, unknown>;
}

/**
 * Keeps records only until the page closes. Tools fall back to it when the device's storage can't be read, so they
 * still work for the visit, and tests use it in place of IndexedDB.
 */
export function createMemoryBackend(initial: Record<string, unknown> = {}): MemoryBackend {
  const records = new Map(Object.entries(initial));
  return {
    records,
    get: async (scope, key) => records.get(`${scope}:${key}`),
    set: async (scope, key, value) => {
      records.set(`${scope}:${key}`, value);
    },
    delete: async (scope, key) => {
      records.delete(`${scope}:${key}`);
    },
  };
}
