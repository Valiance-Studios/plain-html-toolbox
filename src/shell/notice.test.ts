import {afterEach, beforeEach, describe, expect, it, vi} from 'vite-plus/test';
import {askPermission, showNotice} from './notice';

describe('notices', () => {
  let host: HTMLElement;
  let controller: AbortController;

  const button = (): HTMLButtonElement => host.querySelector('.notice__button') as HTMLButtonElement;

  beforeEach(() => {
    host = document.createElement('div');
    document.body.append(host);
    controller = new AbortController();
  });

  afterEach(() => {
    controller.abort();
    host.remove();
  });

  it('shows a title and message, without a button', () => {
    showNotice(host, {title: 'No compass', message: 'None here.'});
    expect(host.querySelector('.notice__title')?.textContent).toBe('No compass');
    expect(host.querySelector('.notice__message')?.textContent).toBe('None here.');
    expect(button().hidden).toBe(true);
  });

  it('asks on a press, explains a refusal, and resolves once granted', async () => {
    const request = vi.fn<() => Promise<boolean>>().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    let granted = false;
    void askPermission(
      host,
      {title: 'Use it', message: 'Why.', action: 'Allow', denied: 'Refused.', request},
      controller.signal,
    ).then(() => {
      granted = true;
    });

    expect(button().textContent).toBe('Allow');
    button().click();
    await vi.waitFor(() => expect(host.querySelector('.notice__status')?.textContent).toBe('Refused.'));
    expect(granted).toBe(false);

    button().click();
    await vi.waitFor(() => expect(granted).toBe(true));
    expect(host.querySelector('.notice')).toBeNull();
    expect(request).toHaveBeenCalledTimes(2);
  });
});
