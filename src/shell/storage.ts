/**
 * localStorage that never throws. Browsers can block site data, and the toolbox should still work without it,
 * just without remembering anything.
 */
export interface PreferenceStore {
  get(key: string): string | null;
  set(key: string, value: string): void;
  remove(key: string): void;
}

export const STORAGE_KEYS = {
  colorScheme: 'toolbox:color-scheme',
  lastTool: 'toolbox:last-tool',
} as const;

export function createPreferenceStore(storage: () => Storage = () => window.localStorage): PreferenceStore {
  return {
    get(key) {
      try {
        return storage().getItem(key);
      } catch {
        return null;
      }
    },
    set(key, value) {
      try {
        storage().setItem(key, value);
      } catch {
        // Not remembered, but still applied for this visit.
      }
    },
    remove(key) {
      try {
        storage().removeItem(key);
      } catch {
        // Nothing stored to remove.
      }
    },
  };
}
