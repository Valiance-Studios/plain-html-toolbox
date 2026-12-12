import type {MemoryBackend} from '@shell/testDoubles';
import type {MountedTool} from '@tools/types';

import {afterEach, beforeEach, describe, expect, it, vi} from 'vite-plus/test';
import {createMemoryBackend, createUnusedFileAccess, orientationEvent, stubOrientationEvents} from '@shell/testDoubles';
import {createToolStore} from '@shell/toolStore';
import {mount} from './index';
import {MESSAGES} from './levelUIClass';

describe('Level', () => {
  let host: HTMLElement;
  let backend: MemoryBackend;
  let tool: MountedTool | undefined;
  let unstub: () => void;

  const query = <T extends Element>(selector: string): T => host.querySelector(selector) as T;
  const angle = (): string | null => query('.level__angle').textContent;
  const mountLevel = (): void => {
    tool = mount(host, {store: createToolStore(backend, 'level'), files: createUnusedFileAccess()});
  };
  const tilt = (beta: number, gamma: number): void => {
    // Enough readings for the smoothing to settle.
    for (let i = 0; i < 60; i++) {
      window.dispatchEvent(orientationEvent('deviceorientation', {alpha: 0, beta, gamma}));
      vi.advanceTimersToNextFrame();
    }
  };

  beforeEach(() => {
    vi.useFakeTimers();
    host = document.createElement('div');
    document.body.append(host);
    backend = createMemoryBackend();
    unstub = stubOrientationEvents();
  });

  afterEach(() => {
    tool?.destroy();
    unstub();
    host.remove();
    vi.useRealTimers();
  });

  it('shows how far from flat it is, and when it is level', () => {
    mountLevel();
    tilt(3, 4);
    expect(angle()).toBe('5.0°');
    expect(query('.level').classList.contains('level--level')).toBe(false);

    tilt(0, 0);
    expect(angle()).toBe('0.0°');
    expect(query('.level__state').textContent).toBe(MESSAGES.level);
    expect(query('.level').classList.contains('level--level')).toBe(true);
  });

  it('becomes an edge level when stood up', () => {
    mountLevel();
    tilt(90, 0);
    expect(query<HTMLElement>('.level__vial--edge').hidden).toBe(false);
    expect(query<HTMLElement>('.level__vial--surface').hidden).toBe(true);
  });

  it('keeps a zero, and clears it', async () => {
    mountLevel();
    tilt(2, 0);
    query<HTMLButtonElement>('[data-action="zero"]').click();
    tilt(2, 0);
    expect(angle()).toBe('0.0°');
    await vi.waitFor(() => expect(backend.records.get('level:zero')).toMatchObject({angle: 0}));

    tool?.destroy();
    host.replaceChildren();
    mountLevel();
    await vi.waitFor(() => expect(query<HTMLButtonElement>('[data-action="clear-zero"]').disabled).toBe(false));
    tilt(2, 0);
    expect(angle()).toBe('0.0°');

    query<HTMLButtonElement>('[data-action="clear-zero"]').click();
    tilt(2, 0);
    expect(angle()).toBe('2.0°');
    await vi.waitFor(() => expect(backend.records.has('level:zero')).toBe(false));
  });
});
