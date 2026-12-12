/**
 * The sound when a countdown ends.
 */
export interface Alarm {
  /**
   * Prepares the audio. Call it while handling a press, since browsers only let a page start audio after one.
   */
  unlock(): void;

  /**
   * Sounds the alarm `delayMs` from now, replacing any alarm already set.
   */
  set(delayMs: number): void;

  /**
   * Silences the alarm, whether it's waiting or sounding.
   */
  cancel(): void;

  dispose(): void;
}

const BEEP_HZ = 880;
const BEEP_SECONDS = 0.12;
const BEEPS_PER_RING = 4;
const RINGS = 6;
const RING_SECONDS = 1;
const VOLUME = 0.25;

/**
 * An alarm scheduled on the audio clock when it's set, rather than started by a timer when the countdown ends. Pages
 * in the background have their timers slowed, but the audio clock keeps time, so the alarm still sounds on time.
 */
class WebAudioAlarm implements Alarm {
  private context: AudioContext | undefined;
  private oscillator: OscillatorNode | undefined;

  unlock(): void {
    this.context ??= new AudioContext();
    if (this.context.state === 'suspended') {
      void this.context.resume();
    }
  }

  set(delayMs: number): void {
    this.cancel();
    this.unlock();
    const context = this.context;
    if (!context) {
      return;
    }

    const start = context.currentTime + Math.max(0, delayMs) / 1000;
    const gain = context.createGain();
    gain.gain.setValueAtTime(0, 0);

    // Rings of short beeps, like a kitchen timer. Each beep ramps in and out over 5ms, so it doesn't click.
    for (let ring = 0; ring < RINGS; ring++) {
      for (let beep = 0; beep < BEEPS_PER_RING; beep++) {
        const at = start + ring * RING_SECONDS + beep * BEEP_SECONDS * 2;
        gain.gain.setValueAtTime(0, at);
        gain.gain.linearRampToValueAtTime(VOLUME, at + 0.005);
        gain.gain.setValueAtTime(VOLUME, at + BEEP_SECONDS - 0.005);
        gain.gain.linearRampToValueAtTime(0, at + BEEP_SECONDS);
      }
    }

    const oscillator = context.createOscillator();
    oscillator.type = 'square';
    oscillator.frequency.value = BEEP_HZ;
    oscillator.connect(gain).connect(context.destination);
    oscillator.start(start);
    oscillator.stop(start + RINGS * RING_SECONDS);
    this.oscillator = oscillator;
  }

  cancel(): void {
    if (!this.oscillator) {
      return;
    }
    // Disconnecting silences it whether it's still waiting or already sounding.
    this.oscillator.disconnect();
    this.oscillator = undefined;
  }

  dispose(): void {
    this.cancel();
    void this.context?.close();
    this.context = undefined;
  }
}

/**
 * Stands in where there's no Web Audio, such as in tests. The timer still shows that time's up.
 */
class SilentAlarm implements Alarm {
  unlock(): void {}
  set(): void {}
  cancel(): void {}
  dispose(): void {}
}

export function createAlarm(): Alarm {
  return typeof AudioContext === 'function' ? new WebAudioAlarm() : new SilentAlarm();
}
