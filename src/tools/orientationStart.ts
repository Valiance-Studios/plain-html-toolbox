import type {OrientationKind, OrientationReading} from '@lib/orientation';
import type {NoticeContent} from '@shell/notice';

import {
  hasOrientationEvents,
  needsOrientationPermission,
  requestOrientationPermission,
  watchOrientation,
} from '@lib/orientation';

import {askPermission, showNotice} from '@shell/notice';

export interface OrientationStartOptions {
  readonly kind: OrientationKind;

  /**
   * The tool's own content, hidden while a notice shows in its place.
   */
  readonly content: HTMLElement;
  readonly noticeHost: HTMLElement;

  /**
   * Why the tool needs the sensor, shown where the browser needs a press to ask for access.
   */
  readonly permission: NoticeContent;
  readonly unavailable: NoticeContent;
  readonly signal: AbortSignal;
  readonly onReading: (reading: OrientationReading) => void;
}

export const PERMISSION_ACTION = 'Allow motion access';
export const PERMISSION_DENIED =
  'Motion access was refused. To allow it, close Safari completely, open the toolbox again, and choose Allow.';

/**
 * Starts a tool that reads the orientation sensor: asks for access first where the browser needs a press for that,
 * and shows a notice instead of the tool where there's no such sensor, such as on a laptop.
 */
export async function startOrientation(options: OrientationStartOptions): Promise<void> {
  const {content, noticeHost, signal} = options;
  const showUnavailable = (): void => {
    content.hidden = true;
    showNotice(noticeHost, options.unavailable);
  };

  if (!hasOrientationEvents()) {
    showUnavailable();
    return;
  }
  if (needsOrientationPermission()) {
    content.hidden = true;
    await askPermission(
      noticeHost,
      {
        ...options.permission,
        action: PERMISSION_ACTION,
        denied: PERMISSION_DENIED,
        request: requestOrientationPermission,
      },
      signal,
    );
    content.hidden = false;
  }

  watchOrientation(options.kind, {onReading: options.onReading, onUnavailable: showUnavailable}, signal);
}
