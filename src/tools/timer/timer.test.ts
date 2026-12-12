import type {MemoryBackend} from '@shell/testDoubles';
import type {MountedTool} from '@tools/types';
import type {Alarm} from './alarm';

import {afterEach, beforeEach, describe, expect, it, vi} from 'vite-plus/test';
import {createMemoryBackend, createUnusedFileAccess} from '@shell/testDoubles';
import {createToolStore} from '@shell/toolStore';
import {mount} from './index';
import markup from './timer.html?raw';
import {MESSAGES, TimerUI} from './timerUIClass';

describe('Timer', () => {
  let host: HTMLElement;
  let backend: MemoryBackend;
  let tool: MountedTool;

  const query = <T extends Element>(selector: string): T => host.querySelector(selector) as T;
  const button = (action: string): HTMLButtonElement => query(`[data-action="${action}"]`);
  const countdownText = (): string | null => query('.timer__display--countdown').textContent;
  const stopwatchText = (): string | null => query('.timer__display--stopwatch').textContent;
  const status = (): string | null => query('.timer__status').textContent;
  const field = (unit: string): HTMLInputElement => query(`[data-unit="${unit}"]`);
  const ring = (): HTMLProgressElement => query('.timer__ring');

  const mountTimer = async (): Promise<void> => {
    tool = mount(host, {store: createToolStore(backend, 'timer'), files: createUnusedFileAccess()});
    await vi.waitFor(() => expect(query<HTMLElement>('.timer').inert).toBe(false));
  };

  const setField = (unit: string, value: string): void => {
    field(unit).value = value;
    field(unit).dispatchEvent(new Event('input', {bubbles: true}));
    field(unit).dispatchEvent(new Event('change', {bubbles: true}));
  };

  const chooseMode = (mode: string): void => {
    const input = query<HTMLInputElement>(`input[name="timer-mode"][value="${mode}"]`);
    input.checked = true;
    input.dispatchEvent(new Event('change', {bubbles: true}));
  };

  const press = (key: string, target: EventTarget = document.body): void => {
    target.dispatchEvent(new KeyboardEvent('keydown', {key, bubbles: true, cancelable: true}));
  };

  beforeEach(() => {
    vi.useFakeTimers({now: 1_000_000});
    host = document.createElement('div');
    document.body.append(host);
    backend = createMemoryBackend();
  });

  afterEach(() => {
    tool?.destroy();
    host.remove();
    vi.useRealTimers();
  });

  describe('countdown', () => {
    it('shows the duration fields until started, then counts down', async () => {
      await mountTimer();
      expect(query<HTMLElement>('.timer__duration').hidden).toBe(false);
      expect(countdownText()).toBe('05:00');

      button('countdown-toggle').click();
      expect(query<HTMLElement>('.timer__duration').hidden).toBe(true);
      expect(button('countdown-toggle').textContent).toBe('Pause');

      vi.advanceTimersByTime(61_100);
      expect(countdownText()).toBe('03:59');
      expect(ring().value).toBeCloseTo(239 / 300, 2);
    });

    it("announces when time's up", async () => {
      await mountTimer();
      setField('minutes', '0');
      setField('seconds', '3');
      button('countdown-toggle').click();
      vi.advanceTimersByTime(3100);
      expect(status()).toBe(MESSAGES.done);
      expect(query('.timer').classList.contains('timer--done')).toBe(true);
      expect(button('countdown-toggle').textContent).toBe('Restart');
    });

    it('can be edited while paused, filling the ring back up against the original duration', async () => {
      await mountTimer();
      button('countdown-toggle').click();
      vi.advanceTimersByTime(120_000);
      button('countdown-toggle').click();

      expect(query<HTMLElement>('.timer__duration').hidden).toBe(false);
      expect(field('minutes').value).toBe('3');
      expect(ring().value).toBeCloseTo(0.6, 2);

      setField('minutes', '4');
      expect(ring().value).toBeCloseTo(0.8, 2);
      expect(button('countdown-toggle').textContent).toBe('Resume');

      button('countdown-toggle').click();
      expect(countdownText()).toBe('04:00');
      expect(ring().value).toBeCloseTo(0.8, 2);
    });

    it('starts a new timer when paused and given more than the original duration', async () => {
      await mountTimer();
      button('countdown-toggle').click();
      vi.advanceTimersByTime(60_000);
      button('countdown-toggle').click();
      query<HTMLButtonElement>('[data-minutes="10"]').click();

      expect(ring().value).toBe(1);
      expect(button('countdown-toggle').textContent).toBe('Start');
      button('countdown-toggle').click();
      expect(countdownText()).toBe('10:00');
    });

    it('clamps typed fields to their units', async () => {
      await mountTimer();
      setField('minutes', '75');
      setField('seconds', '-3');
      expect(field('minutes').value).toBe('59');
      expect(field('seconds').value).toBe('0');
    });

    it('sets the time from a preset, and disables presets only while running', async () => {
      await mountTimer();
      query<HTMLButtonElement>('[data-minutes="25"]').click();
      expect(field('minutes').value).toBe('25');
      button('countdown-toggle').click();
      expect(query<HTMLButtonElement>('[data-minutes="1"]').disabled).toBe(true);
    });

    it('disables Start with no duration', async () => {
      await mountTimer();
      setField('minutes', '0');
      expect(button('countdown-toggle').disabled).toBe(true);
    });

    it('keeps running after the tool is closed and opened again', async () => {
      await mountTimer();
      button('countdown-toggle').click();
      await vi.waitFor(() =>
        expect(backend.records.get('timer:countdown')).toMatchObject({startedAt: expect.any(Number)}),
      );
      tool.destroy();
      host.replaceChildren();
      vi.setSystemTime(Date.now() + 120_000);

      await mountTimer();
      expect(countdownText()).toBe('03:00');
      expect(button('countdown-toggle').textContent).toBe('Pause');
    });

    it('sets the alarm when started, and cancels it when paused or reset', async () => {
      host.innerHTML = markup;
      const set = vi.fn<(delayMs: number) => void>();
      const cancel = vi.fn<() => void>();
      const dispose = vi.fn<() => void>();
      const alarm: Alarm = {unlock: vi.fn<() => void>(), set, cancel, dispose};
      const ui = new TimerUI(query('.timer'), createToolStore(backend, 'timer'), {now: Date.now, alarm});
      tool = {options: [], destroy: () => ui.destroy()};
      await vi.waitFor(() => expect(query<HTMLElement>('.timer').inert).toBe(false));

      button('countdown-toggle').click();
      expect(set).toHaveBeenCalledWith(300_000);
      vi.advanceTimersByTime(1000);
      button('countdown-toggle').click();
      expect(cancel).toHaveBeenCalledTimes(1);
      button('countdown-reset').click();
      expect(cancel).toHaveBeenCalledTimes(2);
      tool.destroy();
      expect(dispose).toHaveBeenCalled();
    });
  });

  describe('stopwatch', () => {
    it('runs, laps, pauses, and resets', async () => {
      await mountTimer();
      chooseMode('stopwatch');
      expect(query<HTMLElement>('.timer__view--stopwatch').hidden).toBe(false);
      expect(button('stopwatch-lap-reset').disabled).toBe(true);

      button('stopwatch-toggle').click();
      vi.advanceTimersByTime(1234);
      button('stopwatch-lap-reset').click();
      expect(stopwatchText()).toBe('00:01.23');
      vi.advanceTimersByTime(1000);
      button('stopwatch-lap-reset').click();

      const laps = [...host.querySelectorAll('.timer__lap')].map((lap) =>
        [...lap.children].map((cell) => cell.textContent),
      );
      expect(laps).toEqual([
        ['Lap 2', '00:01.00', '00:02.23'],
        ['Lap 1', '00:01.23', '00:01.23'],
      ]);

      button('stopwatch-toggle').click();
      expect(button('stopwatch-lap-reset').textContent).toBe('Reset');
      button('stopwatch-lap-reset').click();
      expect(stopwatchText()).toBe('00:00.00');
      expect(host.querySelectorAll('.timer__lap')).toHaveLength(0);
    });

    it('remembers the mode', async () => {
      await mountTimer();
      chooseMode('stopwatch');
      await vi.waitFor(() => expect(backend.records.get('timer:mode')).toBe('stopwatch'));
      tool.destroy();
      host.replaceChildren();
      await mountTimer();
      expect(tool.options[0]?.value()).toBe('stopwatch');
    });
  });

  describe('keys', () => {
    it('starts and pauses with Space, laps with L, and resets with R', async () => {
      await mountTimer();
      chooseMode('stopwatch');
      press(' ');
      vi.advanceTimersByTime(500);
      press('l');
      expect(host.querySelectorAll('.timer__lap')).toHaveLength(1);
      press(' ');
      press('r');
      expect(stopwatchText()).toBe('00:00.00');
    });

    it('leaves keys typed into a field to the field', async () => {
      await mountTimer();
      press(' ', field('minutes'));
      expect(button('countdown-toggle').textContent).toBe('Start');
    });

    it('ignores keys held with Ctrl or ⌘', async () => {
      await mountTimer();
      document.body.dispatchEvent(new KeyboardEvent('keydown', {key: 'r', ctrlKey: true, bubbles: true}));
      button('countdown-toggle').click();
      document.body.dispatchEvent(new KeyboardEvent('keydown', {key: 'r', metaKey: true, bubbles: true}));
      expect(button('countdown-toggle').textContent).toBe('Pause');
    });
  });

  it('says when the device is not keeping the timer', async () => {
    backend.get = () => Promise.reject(new Error('Blocked'));
    await mountTimer();
    expect(status()).toBe(MESSAGES.unsaved);
  });
});
