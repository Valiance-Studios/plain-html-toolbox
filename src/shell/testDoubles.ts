/**
 * Stand-ins for the shell's services in tests, since jsdom has no IndexedDB or file pickers.
 */
import type {FileAccess} from './files';
import type {ToolServices} from './toolbox';
import type {StorageBackend} from './toolStore';

export interface MemoryBackend extends StorageBackend {
  /**
   * Every stored record, keyed `scope:key`.
   */
  readonly records: Map<string, unknown>;
}

export function createMemoryBackend(initial: Record<string, unknown> = {}): MemoryBackend {
  const records = new Map(Object.entries(initial));
  return {
    records,
    get: async (scope, key) => records.get(`${scope}:${key}`),
    set: async (scope, key, value) => {
      records.set(`${scope}:${key}`, value);
    },
  };
}

export function createUnusedFileAccess(): FileAccess {
  return {
    open: () => Promise.reject(new Error('Not expected in this test.')),
    save: () => Promise.reject(new Error('Not expected in this test.')),
  };
}

export function createTestServices(): ToolServices {
  return {storage: createMemoryBackend(), files: createUnusedFileAccess()};
}
