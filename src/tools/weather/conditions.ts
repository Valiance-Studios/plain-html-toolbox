/**
 * What the forecast's numbers mean: weather codes as words and icons, units, and the place's local times. No DOM.
 */
import type {DayForecast, Forecast, HourForecast} from './openMeteo';

/**
 * The icons in `weather.html`'s sprite. Clear and partly cloudy skies have a night version.
 */
export type WeatherIcon = 'clear' | 'partly' | 'cloudy' | 'fog' | 'drizzle' | 'rain' | 'snow' | 'thunder';

interface Condition {
  readonly label: string;
  readonly icon: WeatherIcon;
}

/**
 * WMO weather interpretation codes, as Open-Meteo documents them.
 */
const CONDITIONS: Readonly<Record<number, Condition>> = {
  0: {label: 'Clear', icon: 'clear'},
  1: {label: 'Mainly clear', icon: 'clear'},
  2: {label: 'Partly cloudy', icon: 'partly'},
  3: {label: 'Overcast', icon: 'cloudy'},
  45: {label: 'Fog', icon: 'fog'},
  48: {label: 'Freezing fog', icon: 'fog'},
  51: {label: 'Light drizzle', icon: 'drizzle'},
  53: {label: 'Drizzle', icon: 'drizzle'},
  55: {label: 'Heavy drizzle', icon: 'drizzle'},
  56: {label: 'Freezing drizzle', icon: 'drizzle'},
  57: {label: 'Heavy freezing drizzle', icon: 'drizzle'},
  61: {label: 'Light rain', icon: 'rain'},
  63: {label: 'Rain', icon: 'rain'},
  65: {label: 'Heavy rain', icon: 'rain'},
  66: {label: 'Freezing rain', icon: 'rain'},
  67: {label: 'Heavy freezing rain', icon: 'rain'},
  71: {label: 'Light snow', icon: 'snow'},
  73: {label: 'Snow', icon: 'snow'},
  75: {label: 'Heavy snow', icon: 'snow'},
  77: {label: 'Snow grains', icon: 'snow'},
  80: {label: 'Light showers', icon: 'rain'},
  81: {label: 'Showers', icon: 'rain'},
  82: {label: 'Heavy showers', icon: 'rain'},
  85: {label: 'Snow showers', icon: 'snow'},
  86: {label: 'Heavy snow showers', icon: 'snow'},
  95: {label: 'Thunderstorm', icon: 'thunder'},
  96: {label: 'Thunderstorm with hail', icon: 'thunder'},
  99: {label: 'Thunderstorm with heavy hail', icon: 'thunder'},
};

const UNKNOWN: Condition = {label: 'Unknown', icon: 'cloudy'};

export function conditionOf(code: number): Condition {
  return CONDITIONS[code] ?? UNKNOWN;
}

/**
 * The sprite symbol's id for a condition, with the night version where there is one.
 */
export function iconId(code: number, isDay: boolean): string {
  const {icon} = conditionOf(code);
  const night = !isDay && (icon === 'clear' || icon === 'partly');
  return `weather-icon-${icon}${night ? '-night' : ''}`;
}

export const UNIT_SYSTEMS = ['metric', 'imperial'] as const;
export type UnitSystem = (typeof UNIT_SYSTEMS)[number];

/**
 * Imperial where the reader's region uses it, such as the US, and metric everywhere else.
 */
export function defaultUnits(language: string): UnitSystem {
  try {
    const region = new Intl.Locale(language).maximize().region;
    return region === 'US' || region === 'LR' || region === 'MM' ? 'imperial' : 'metric';
  } catch {
    return 'metric';
  }
}

export interface Formatters {
  readonly temperature: (celsius: number) => string;

  /**
   * A temperature without its unit, such as 21°, for lists where the unit is clear.
   */
  readonly shortTemperature: (celsius: number) => string;
  readonly speed: (kmh: number) => string;
  readonly precipitation: (mm: number) => string;
  readonly percent: (value: number) => string;
}

export function formattersFor(units: UnitSystem, locale?: string): Formatters {
  const imperial = units === 'imperial';
  const temperature = new Intl.NumberFormat(locale, {
    style: 'unit',
    unit: imperial ? 'fahrenheit' : 'celsius',
    maximumFractionDigits: 0,
  });
  const whole = new Intl.NumberFormat(locale, {maximumFractionDigits: 0});
  const speed = new Intl.NumberFormat(locale, {
    style: 'unit',
    unit: imperial ? 'mile-per-hour' : 'kilometer-per-hour',
    maximumFractionDigits: 0,
  });
  const precipitation = new Intl.NumberFormat(locale, {
    style: 'unit',
    unit: imperial ? 'inch' : 'millimeter',
    maximumFractionDigits: imperial ? 2 : 1,
  });
  const percent = new Intl.NumberFormat(locale, {style: 'percent', maximumFractionDigits: 0});
  const toTemperature = (celsius: number): number => (imperial ? (celsius * 9) / 5 + 32 : celsius);

  return {
    // Rounded first, so -0.4° shows as 0°, not -0°.
    temperature: (celsius) => temperature.format(Math.round(toTemperature(celsius)) || 0),
    shortTemperature: (celsius) => `${whole.format(Math.round(toTemperature(celsius)) || 0)}°`,
    speed: (kmh) => speed.format(imperial ? kmh / 1.609344 : kmh),
    precipitation: (mm) => precipitation.format(imperial ? mm / 25.4 : mm),
    percent: (value) => percent.format(value / 100),
  };
}

const COMPASS_POINTS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] as const;

/**
 * Where the wind blows from, as one of eight compass points.
 */
export function windFrom(degrees: number): string {
  return COMPASS_POINTS[Math.round((((degrees % 360) + 360) % 360) / 45) % 8] ?? 'N';
}

/**
 * The next 24 hours, starting with the one under way.
 */
export function upcomingHours(forecast: Forecast, count = 24): HourForecast[] {
  const hour = forecast.current.time.slice(0, 13);
  const start = forecast.hourly.findIndex((entry) => entry.time.slice(0, 13) >= hour);
  return start === -1 ? [] : forecast.hourly.slice(start, start + count);
}

/**
 * The lowest low and highest high across the days, for drawing each day's range on one scale.
 */
export function temperatureSpan(days: readonly DayForecast[]): {low: number; high: number} {
  return {
    low: Math.min(...days.map((day) => day.low)),
    high: Math.max(...days.map((day) => day.high)),
  };
}

/**
 * A local time string, `YYYY-MM-DDTHH:mm` or `YYYY-MM-DD`, as a `Date` whose UTC fields hold it. Formatting it
 * with `timeZone: 'UTC'` shows the place's own wall-clock time, wherever the reader is.
 */
export function wallClock(local: string): Date {
  const [date = '', time = '00:00'] = local.split('T');
  const [year = 1970, month = 1, day = 1] = date.split('-').map(Number);
  const [hours = 0, minutes = 0] = time.split(':').map(Number);
  return new Date(Date.UTC(year, month - 1, day, hours, minutes));
}

export interface TimeFormatters {
  readonly hour: (local: string) => string;
  readonly time: (local: string) => string;
  readonly weekday: (local: string) => string;
}

export function timeFormattersFor(locale?: string): TimeFormatters {
  const hour = new Intl.DateTimeFormat(locale, {hour: 'numeric', timeZone: 'UTC'});
  const time = new Intl.DateTimeFormat(locale, {timeStyle: 'short', timeZone: 'UTC'});
  const weekday = new Intl.DateTimeFormat(locale, {weekday: 'short', timeZone: 'UTC'});
  return {
    hour: (local) => hour.format(wallClock(local)),
    time: (local) => time.format(wallClock(local)),
    weekday: (local) => weekday.format(wallClock(local)),
  };
}
