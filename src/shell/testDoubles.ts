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
