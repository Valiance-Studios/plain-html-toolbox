import type {MountedTool} from '@tools/types';

import {afterEach, beforeEach, describe, expect, it} from 'vite-plus/test';
import {mount} from './index';

describe('CalculatorUI Integration', () => {
  let host: HTMLElement;
  let tool: MountedTool;

  // The real calculator.html, so a key with the wrong value fails here.
  beforeEach(() => {
    host = document.createElement('div');
    document.body.append(host);
    tool = mount(host);
  });

  // Stops this test's calculator from also responding to the next test's key presses.
  afterEach(() => {
    tool.destroy();
    host.remove();
  });

  const byId = (id: string): HTMLButtonElement => {
    const element = host.querySelector<HTMLButtonElement>(`#${id}`);
    if (!element) {
      throw new Error(`No #${id} in calculator.html`);
    }
    return element;
  };

  const click = (id: string): void => byId(id).click();

  const pressKey = (key: string, modifiers: KeyboardEventInit = {}): KeyboardEvent => {
    const event = new KeyboardEvent('keydown', {key, cancelable: true, ...modifiers});
    window.dispatchEvent(event);
    return event;
  };

  const primaryText = (): string | null => byId('display-primary').textContent;
  const secondaryText = (): string | null => byId('display-secondary').textContent;
  const mode = (): string =>
    host.querySelector('.calculator')?.classList.contains('calculator--scientific') ? 'scientific' : 'basic';

  it('should update the displays when keys are clicked', () => {
    click('btn-num-7');
    expect(primaryText()).toBe('7');

    click('btn-op-plus');
    expect(secondaryText()).toBe('7 +');

    click('btn-num-3');
    expect(primaryText()).toBe('3');

    click('btn-op-equals');
    expect(primaryText()).toBe('10');
  });

  it('should respond to physical keyboard events', () => {
    pressKey('5');
    expect(primaryText()).toBe('5');
  });

  it('should stop responding to keys once destroyed', () => {
    tool.destroy();

    const event = pressKey('5');
    expect(primaryText()).toBe('0');
    expect(event.defaultPrevented).toBe(false);
  });

  describe('View option', () => {
    const viewOption = () => {
      const option = tool.options.find((candidate) => candidate.id === 'view');
      if (!option) {
        throw new Error('The calculator has no view option');
      }
      return option;
    };

    it('should offer the basic and scientific views', () => {
      expect(viewOption().choices.map((choice) => choice.value)).toEqual(['basic', 'scientific']);
      expect(viewOption().value()).toBe('basic');
    });

    it('should switch views when a choice is selected', () => {
      viewOption().select('scientific');
      expect(mode()).toBe('scientific');
      expect(byId('btn-toggle-mode').textContent).toBe('BASIC');

      viewOption().select('basic');
      expect(mode()).toBe('basic');
    });

    it("should report a view changed with the calculator's own key", () => {
      pressKey('m');
      expect(viewOption().value()).toBe('scientific');
    });

    it('should ignore an unknown choice', () => {
      viewOption().select('graphing');
      expect(mode()).toBe('basic');
    });
  });

  describe('Scientific view', () => {
    it('should start in the basic view', () => {
      expect(mode()).toBe('basic');
      expect(byId('btn-toggle-mode').textContent).toBe('SCI');
    });

    it('should switch views with the toggle button', () => {
      const toggle = byId('btn-toggle-mode');

      toggle.click();
      expect(mode()).toBe('scientific');
      expect(toggle.textContent).toBe('BASIC');

      toggle.click();
      expect(mode()).toBe('basic');
      expect(toggle.textContent).toBe('SCI');
    });

    it('should switch views with the M hotkey', () => {
      pressKey('m');
      expect(mode()).toBe('scientific');

      pressKey('m');
      expect(mode()).toBe('basic');
    });

    it('should keep the current value when switching views', () => {
      pressKey('5');
      pressKey('m');
      expect(primaryText()).toBe('5');
    });

    it('should apply functions and constants from their keys', () => {
      pressKey('9');
      click('btn-fn-sqrt');
      expect(primaryText()).toBe('3');

      click('btn-const-pi');
      expect(primaryText()).toBe(String(Math.PI));
    });

    it('should recognise a click on a label nested inside a key', () => {
      pressKey('3');
      host.querySelector<HTMLElement>('#btn-fn-square sup')?.click();
      expect(primaryText()).toBe('9');
    });

    it('should show and switch the angle unit', () => {
      const toggle = byId('btn-toggle-angle');
      expect(toggle.textContent).toBe('DEG');

      toggle.click();
      expect(toggle.textContent).toBe('RAD');

      pressKey('m');
      pressKey('d');
      expect(toggle.textContent).toBe('DEG');
    });

    it('should only respond to scientific hotkeys in the scientific view', () => {
      pressKey('9');

      const ignored = pressKey('r');
      expect(primaryText()).toBe('9');
      expect(ignored.defaultPrevented).toBe(false);

      pressKey('m');
      const handled = pressKey('r');
      expect(primaryText()).toBe('3');
      expect(handled.defaultPrevented).toBe(true);
    });

    it.each([
      ['s', '0'],
      ['c', '1'],
      ['t', '0'],
      ['S', '0'],
      ['C', '90'],
      ['T', '0'],
      ['r', '0'],
      ['R', '0'],
      ['q', '0'],
    ])('should apply the %s hotkey to the current value', (key, expected) => {
      pressKey('m');
      pressKey(key);
      expect(primaryText()).toBe(expected);
    });

    it('should evaluate an expression typed with hotkeys', () => {
      pressKey('m');
      ['2', '*', '(', '3', '+', '4', ')', '^', '2', 'Enter'].forEach((key) => pressKey(key));
      expect(primaryText()).toBe('98');
    });

    it('should enter modulo with Shift+M without switching views', () => {
      pressKey('m');
      ['7', 'M', '3', 'Enter'].forEach((key) => pressKey(key));
      expect(primaryText()).toBe('1');
      expect(mode()).toBe('scientific');
    });

    it('should enter logs and constants with hotkeys', () => {
      pressKey('m');
      pressKey('e');
      pressKey('n');
      expect(primaryText()).toBe('1');

      pressKey('p');
      expect(primaryText()).toBe(String(Math.PI));

      ['1', '0', '0', 'l'].forEach((key) => pressKey(key));
      expect(primaryText()).toBe('2');
    });

    it.each([['metaKey'], ['ctrlKey'], ['altKey']])('should leave browser shortcuts using %s alone', (modifier) => {
      pressKey('m');
      pressKey('9');

      for (const key of ['r', '1', 'm']) {
        const event = pressKey(key, {[modifier]: true});
        expect(event.defaultPrevented).toBe(false);
      }

      expect(primaryText()).toBe('9');
      expect(mode()).toBe('scientific');
    });
  });

  it('should apply percent from the keyboard', () => {
    pressKey('5');
    pressKey('%');
    expect(primaryText()).toBe('0.05');
  });

  it("should publish each display's text length so the stylesheet can scale it to fit", () => {
    const primaryDisplay = byId('display-primary');
    const secondaryDisplay = byId('display-secondary');

    click('btn-num-7');
    click('btn-num-7');
    click('btn-num-7');
    expect(primaryDisplay.style.getPropertyValue('--display-length')).toBe('3');

    click('btn-op-plus');
    expect(secondaryDisplay.style.getPropertyValue('--display-length')).toBe('5');
  });

  it('should never publish a zero length, which would divide by zero in the stylesheet', () => {
    const secondaryDisplay = byId('display-secondary');

    ['btn-num-7', 'btn-op-plus', 'btn-num-3', 'btn-op-equals'].forEach(click);

    expect(secondaryDisplay.textContent).toBe('');
    expect(secondaryDisplay.style.getPropertyValue('--display-length')).toBe('1');
  });
});
