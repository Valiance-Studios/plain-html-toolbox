import {describe, expect, it} from 'vite-plus/test';

import {isOneOf} from './guards';

describe('isOneOf', () => {
  const FONTS = ['sans', 'mono'] as const;

  it('accepts the listed values', () => {
    expect(isOneOf(FONTS, 'sans')).toBe(true);
    expect(isOneOf(FONTS, 'mono')).toBe(true);
  });

  it('rejects anything else', () => {
    expect(isOneOf(FONTS, 'serif')).toBe(false);
    expect(isOneOf(FONTS, undefined)).toBe(false);
    expect(isOneOf(FONTS, null)).toBe(false);
    expect(isOneOf(FONTS, 1)).toBe(false);
  });
});
