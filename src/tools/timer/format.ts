import {splitDuration} from './clocks';

/**
 * Durations as a clock shows them, such as `05:00` or `1:02:03.45`, in the reader's locale. Hours appear only when
 * there are some.
 */
const countdownFormat = new Intl.DurationFormat(undefined, {style: 'digital', hoursDisplay: 'auto'});
const stopwatchFormat = new Intl.DurationFormat(undefined, {
  style: 'digital',
  hoursDisplay: 'auto',
  fractionalDigits: 2,
});

/**
 * Whole seconds, rounded up, so the last second shows as `00:01` rather than `00:00`.
 */
export function formatCountdown(ms: number): string {
  return countdownFormat.format(splitDuration(ms));
}

/**
 * Hundredths of a second, rounded down, so it never shows a time that hasn't passed yet.
 */
export function formatStopwatch(ms: number): string {
  const hundredths = Math.floor(ms / 10);
  const totalSeconds = Math.floor(hundredths / 100);
  return stopwatchFormat.format({
    hours: Math.floor(totalSeconds / 3600),
    minutes: Math.floor((totalSeconds % 3600) / 60),
    seconds: totalSeconds % 60,
    milliseconds: (hundredths % 100) * 10,
  });
}
