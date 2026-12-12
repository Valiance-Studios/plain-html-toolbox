/**
 * Keeps the screen on while something needs watching, such as a running timer. The browser releases the lock
 * whenever the page is hidden, so it's requested again when the page comes back. Where the Screen Wake Lock API is
 * missing, or the request is refused, the screen sleeps as usual.
 */
export class ScreenWakeLock {
  private wanted = false;
  private sentinel: WakeLockSentinel | undefined;
  private requesting = false;

  constructor(signal: AbortSignal) {
    document.addEventListener(
      'visibilitychange',
      () => {
        if (document.visibilityState === 'visible') {
          void this.sync();
        }
      },
      {signal},
    );
    signal.addEventListener('abort', () => this.hold(false));
  }

  /**
   * Whether the screen should stay on.
   */
  hold(wanted: boolean): void {
    if (wanted !== this.wanted) {
      this.wanted = wanted;
      void this.sync();
    }
  }

  private async sync(): Promise<void> {
    if (!this.wanted) {
      const sentinel = this.sentinel;
      this.sentinel = undefined;
      await sentinel?.release();
      return;
    }
    if ((this.sentinel && !this.sentinel.released) || this.requesting) {
      return;
    }
    if (!('wakeLock' in navigator) || document.visibilityState !== 'visible') {
      return;
    }

    this.requesting = true;
    try {
      this.sentinel = await navigator.wakeLock.request('screen');
    } catch {
      // Refused, such as on low battery. The screen sleeps as usual.
    } finally {
      this.requesting = false;
    }
    // It may have stopped being wanted while the request was pending.
    if (!this.wanted) {
      await this.sync();
    }
  }
}
