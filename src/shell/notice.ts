/**
 * Cards a tool shows in place of its content: a notice, such as "No compass on this device", or a request for
 * access to a sensor, the location, the microphone, or the camera. Browsers only ask for most of those after a press,
 * and a page should say why it wants access before the browser asks, so the card explains, and its button asks.
 */
import './notice.css';
import {requireElement} from '@lib/dom';
import markup from './notice.html?raw';

export interface NoticeContent {
  readonly title: string;
  readonly message: string;
}

export interface PermissionRequest extends NoticeContent {
  /**
   * The button's label, such as "Allow motion access".
   */
  readonly action: string;

  /**
   * Asks for access. Called while handling the press. Resolves `true` if access was granted.
   */
  request(): Promise<boolean>;

  /**
   * Shown if access is refused, saying how to allow it. The button stays, to try again.
   */
  readonly denied: string;
}

/**
 * Replaces `host`'s content with a notice card, and returns the card.
 */
export function showNotice(host: HTMLElement, content: NoticeContent): HTMLElement {
  const template = document.createElement('template');
  template.innerHTML = markup;
  const card = template.content.firstElementChild as HTMLElement;
  requireElement(card, '.notice__title').textContent = content.title;
  requireElement(card, '.notice__message').textContent = content.message;
  host.replaceChildren(card);
  return card;
}

/**
 * Shows a card explaining what access is for, with a button that asks for it. Resolves once access is granted,
 * after removing the card. Never resolves if `signal` aborts first.
 */
export function askPermission(host: HTMLElement, request: PermissionRequest, signal: AbortSignal): Promise<void> {
  const card = showNotice(host, request);
  const button = requireElement<HTMLButtonElement>(card, '.notice__button');
  const status = requireElement<HTMLElement>(card, '.notice__status');
  button.textContent = request.action;
  button.hidden = false;

  return new Promise((resolve) => {
    button.addEventListener(
      'click',
      async () => {
        button.disabled = true;
        const granted = await request.request();
        if (signal.aborted) {
          return;
        }
        button.disabled = false;
        if (granted) {
          card.remove();
          resolve();
        } else {
          status.textContent = request.denied;
        }
      },
      {signal},
    );
  });
}
