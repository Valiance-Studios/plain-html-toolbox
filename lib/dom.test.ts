import {describe, expect, it} from 'vite-plus/test';

import {requireElement} from './dom';

describe('requireElement', () => {
  it('finds the element in the root', () => {
    document.body.innerHTML = '<div class="tool"><p class="tool__text">Hi</p></div>';

    expect(requireElement(document, '.tool__text').textContent).toBe('Hi');
  });

  it('names the selector when the element is missing', () => {
    document.body.innerHTML = '<div class="tool"></div>';

    expect(() => requireElement(document, '.tool__text')).toThrow(
      'Cannot find required element. ".tool__text" query returned empty.',
    );
  });
});
