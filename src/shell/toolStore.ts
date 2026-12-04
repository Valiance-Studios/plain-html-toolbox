/**
 * Where tools keep their data, on the device. Tools see only a `ToolStore`, scoped to their own records. The shell
 * chooses the `StorageBackend` behind it, so the storage mechanism, such as IndexedDB, can be swapped without
 * changing any tool.
 */

/**
 * A tool's own records. Every method rejects if the backend fails, such as when the browser blocks site data, so a
 * tool can say its work isn't being kept.
 */
export interface ToolStore {
  /**
   * The stored value, or `undefined` if there's none. Tools check its shape, since an older version may have
   * saved it.
   */
  get(key: string): Promise<unknown>;

  /**
   * Resolves once the value is written. A write that has started finishes even if the tool is destroyed first.
   */
  set(key: string, value: unknown): Promise<void>;

  /**
   * Resolves once the record is gone. Deleting a record that doesn't exist does nothing.
   */
  delete(key: string): Promise<void>;
}

/**
 * A storage mechanism the toolbox can keep tools' data in. Records are grouped by scope, which is the tool's id.
 * Values are anything the structured clone algorithm can copy, such as strings, numbers, plain objects, and Blobs.
 */
export interface StorageBackend {
  get(scope: string, key: string): Promise<unknown>;
  set(scope: string, key: string, value: unknown): Promise<void>;
  delete(scope: string, key: string): Promise<void>;
}

export function createToolStore(backend: StorageBackend, toolId: string): ToolStore {
  return {
    get: (key) => backend.get(toolId, key),
    set: (key, value) => backend.set(toolId, key, value),
    delete: (key) => backend.delete(toolId, key),
  };
}
