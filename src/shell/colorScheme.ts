import type {PreferenceStore} from './storage';

import {requireElement} from '@lib/dom';
import {isOneOf} from '@lib/guards';
import {STORAGE_KEYS} from './storage';

const COLOR_SCHEMES = ['light', 'dark'] as const;
export type ColorScheme = (typeof COLOR_SCHEMES)[number];

export const COLOR_SCHEME_PREFERENCES = ['system', ...COLOR_SCHEMES] as const;
export type ColorSchemePreference = (typeof COLOR_SCHEME_PREFERENCES)[number];

const META_CONTENT: Record<ColorSchemePreference, string> = {
  system: 'light dark',
  light: 'light',
  dark: 'dark',
};

/**
 * Lets people override their system's light or dark setting for the toolbox.
 *
 * The preference is applied through `<meta name="color-scheme">`, which the stylesheet maps to the `color-scheme`
 * property, so every `light-dark()` colour follows it. The inline script in `index.html` applies the stored value
 * before first paint; this class keeps it current afterwards. With no stored value, the toolbox follows the system.
 */
export class ColorSchemeController {
  private listeners = new Set<() => void>();
  private store: PreferenceStore;
  private doc: Document;
  private systemQuery: MediaQueryList;
  private meta: HTMLMetaElement;
  private themeColor: HTMLMetaElement | null;

  constructor(store: PreferenceStore, win: Window = window) {
    const doc = win.document;
    const meta = requireElement<HTMLMetaElement>(doc, 'meta[name="color-scheme"]');

    this.store = store;
    this.doc = doc;
    this.meta = meta;
    this.themeColor = doc.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    this.systemQuery = win.matchMedia('(prefers-color-scheme: dark)');

    this.systemQuery.addEventListener('change', () => this.notify());

    // Another tab changed the preference.
    win.addEventListener('storage', (event) => {
      if (event.key === STORAGE_KEYS.colorScheme) {
        this.apply();
      }
    });

    this.apply();
  }

  preference(): ColorSchemePreference {
    const stored = this.store.get(STORAGE_KEYS.colorScheme);
    return isOneOf(COLOR_SCHEMES, stored) ? stored : 'system';
  }

  systemScheme(): ColorScheme {
    return this.systemQuery.matches ? 'dark' : 'light';
  }

  setPreference(preference: ColorSchemePreference): void {
    if (preference === 'system') {
      this.store.remove(STORAGE_KEYS.colorScheme);
    } else {
      this.store.set(STORAGE_KEYS.colorScheme, preference);
    }

    this.apply(preference);
  }

  /**
   * Calls the listener whenever the preference or the system setting changes. Returns a function that removes it.
   */
  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private apply(preference = this.preference()): void {
    this.meta.content = META_CONTENT[preference];
    this.notify();
  }

  private notify(): void {
    this.updateThemeColor();
    this.listeners.forEach((listener) => listener());
  }

  /**
   * Matches the browser's toolbar to the toolbox bar. Read from the computed style so the colour is only defined in CSS.
   */
  private updateThemeColor(): void {
    const bar = this.doc.querySelector('.toolbox__bar');
    if (this.themeColor && bar) {
      this.themeColor.content = getComputedStyle(bar).backgroundColor;
    }
  }
}
