import type {PreferenceStore} from './storage';

import {afterEach, beforeEach, describe, expect, it, vi} from 'vite-plus/test';
import {ColorSchemeController} from './colorScheme';
import {createPreferenceStore, STORAGE_KEYS} from './storage';

describe('ColorSchemeController', () => {
  let store: PreferenceStore;
  let systemIsDark: boolean;
  let systemListeners: (() => void)[];

  const meta = (): HTMLMetaElement => document.querySelector('meta[name="color-scheme"]') as HTMLMetaElement;

  beforeEach(() => {
    localStorage.clear();
    store = createPreferenceStore();
    systemIsDark = false;
    systemListeners = [];

    document.head.innerHTML = '<meta name="color-scheme" content="light dark">';

    // jsdom has no matchMedia.
    vi.stubGlobal('matchMedia', (query: string) => ({
      get matches() {
        return query === '(prefers-color-scheme: dark)' && systemIsDark;
      },
      addEventListener: (_type: string, listener: () => void) => systemListeners.push(listener),
    }));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('should follow the system with nothing stored', () => {
    const controller = new ColorSchemeController(store);

    expect(controller.preference()).toBe('system');
    expect(meta().content).toBe('light dark');
  });

  it('should apply and remember an override', () => {
    const controller = new ColorSchemeController(store);

    controller.setPreference('dark');

    expect(meta().content).toBe('dark');
    expect(localStorage.getItem(STORAGE_KEYS.colorScheme)).toBe('dark');
    expect(new ColorSchemeController(store).preference()).toBe('dark');
  });

  it('should forget the override when set back to system', () => {
    const controller = new ColorSchemeController(store);

    controller.setPreference('light');
    controller.setPreference('system');

    expect(meta().content).toBe('light dark');
    expect(localStorage.getItem(STORAGE_KEYS.colorScheme)).toBeNull();
  });

  it('should ignore an unrecognised stored value', () => {
    localStorage.setItem(STORAGE_KEYS.colorScheme, 'sepia');

    expect(new ColorSchemeController(store).preference()).toBe('system');
    expect(meta().content).toBe('light dark');
  });

  it('should keep an override that the system setting later matches', () => {
    const controller = new ColorSchemeController(store);
    controller.setPreference('dark');

    systemIsDark = true;
    systemListeners.forEach((listener) => listener());

    expect(controller.preference()).toBe('dark');
  });

  it('should report the system scheme and tell listeners when it changes', () => {
    const controller = new ColorSchemeController(store);
    const listener = vi.fn<() => void>();
    controller.onChange(listener);

    systemIsDark = true;
    systemListeners.forEach((systemListener) => systemListener());

    expect(controller.systemScheme()).toBe('dark');
    expect(listener).toHaveBeenCalled();
  });

  it('should pick up a change made in another tab', () => {
    const controller = new ColorSchemeController(store);

    localStorage.setItem(STORAGE_KEYS.colorScheme, 'dark');
    window.dispatchEvent(new StorageEvent('storage', {key: STORAGE_KEYS.colorScheme}));

    expect(controller.preference()).toBe('dark');
    expect(meta().content).toBe('dark');
  });
});

describe('createPreferenceStore', () => {
  it('should carry on without storage when the browser blocks it', () => {
    const blocked = createPreferenceStore(() => {
      throw new DOMException('Blocked', 'SecurityError');
    });

    expect(blocked.get('key')).toBeNull();
    expect(() => blocked.set('key', 'value')).not.toThrow();
    expect(() => blocked.remove('key')).not.toThrow();
  });
});
