import type {MountedTool} from '@tools/types';

import {afterEach, beforeEach, describe, expect, it, vi} from 'vite-plus/test';
import {SENSOR_TIMEOUT_MS} from '@lib/orientation';
import {orientationEvent, stubOrientationEvents} from '@shell/testDoubles';
import {PERMISSION_ACTION} from '@tools/orientationStart';
import {MESSAGES} from './compassUIClass';
import {mount} from './index';

describe('Compass', () => {
  let host: HTMLElement;
  let tool: MountedTool | undefined;
  let unstub: (() => void) | undefined;

  const query = <T extends Element>(selector: string): T => host.querySelector(selector) as T;
  const mountCompass = (): void => {
    tool = mount(host);
  };
  const sendHeading = (webkitCompassHeading: number, beta = 0): void => {
    window.dispatchEvent(orientationEvent('deviceorientation', {alpha: 0, beta, gamma: 0, webkitCompassHeading}));
    vi.advanceTimersToNextFrame();
  };

  beforeEach(() => {
    vi.useFakeTimers();
    host = document.createElement('div');
    document.body.append(host);
  });

  afterEach(() => {
    tool?.destroy();
    unstub?.();
    host.remove();
    vi.useRealTimers();
  });

  it('says there is no compass where there are no orientation events', () => {
    unstub = stubOrientationEvents('none');
    mountCompass();
    expect(query('.notice__title').textContent).toBe(MESSAGES.unavailable.title);
    expect(query<HTMLElement>('.compass__content').hidden).toBe(true);
  });

  it('says there is no compass if no heading arrives, such as on a laptop', () => {
    unstub = stubOrientationEvents();
    mountCompass();
    vi.advanceTimersByTime(SENSOR_TIMEOUT_MS);
    expect(query('.notice__title').textContent).toBe(MESSAGES.unavailable.title);
  });

  it('turns the dial and shows the heading', () => {
    unstub = stubOrientationEvents();
    mountCompass();
    sendHeading(271);
    expect(query('.compass__degrees').textContent).toBe('271° W');
    expect(query('.compass__direction').textContent).toBe('West');
    expect(query<SVGElement>('.compass__card').style.getPropertyValue('--compass-rotation')).toBe('-271deg');
  });

  it('asks to hold the device flat when it is tilted too far', () => {
    unstub = stubOrientationEvents();
    mountCompass();
    sendHeading(10, 85);
    expect(query('.compass__hint').textContent).toBe(MESSAGES.tilted);
  });

  it('asks for access first where the browser needs a press', async () => {
    const requestPermission = vi.fn<() => Promise<PermissionState>>().mockResolvedValue('granted');
    unstub = stubOrientationEvents(requestPermission);
    mountCompass();
    expect(query<HTMLElement>('.compass__content').hidden).toBe(true);
    expect(query('.notice__button').textContent).toBe(PERMISSION_ACTION);

    query<HTMLButtonElement>('.notice__button').click();
    await vi.waitFor(() => expect(query<HTMLElement>('.compass__content').hidden).toBe(false));
    sendHeading(90);
    expect(query('.compass__degrees').textContent).toBe('90° E');
  });
});
