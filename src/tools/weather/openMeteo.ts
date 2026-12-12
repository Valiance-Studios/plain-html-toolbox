/**
 * Open-Meteo (https://open-meteo.com), a free weather service that needs no account or key, and its responses as
 * the weather tool's own types. Values are metric: °C, km/h, and mm. Times are the place's own local times, as
 * `YYYY-MM-DDTHH:mm` with no offset. No DOM.
 */

export const FORECAST_URL = 'https://api.open-meteo.com/v1/forecast';
export const GEOCODING_URL = 'https://geocoding-api.open-meteo.com/v1/search';
const TIMEOUT_MS = 15_000;

export interface Coordinates {
  readonly latitude: number;
  readonly longitude: number;
}

export interface Place extends Coordinates {
  /**
   * `geo:<Open-Meteo's id>` for a place found by name, or `here` for the device's location.
   */
  readonly id: string;
  readonly name: string;

  /**
   * Where it is, such as "State of Berlin, Germany".
   */
  readonly detail: string;
}

export interface CurrentConditions {
  readonly time: string;
  readonly temperature: number;
  readonly feelsLike: number;
  readonly humidity: number;
  readonly code: number;
  readonly isDay: boolean;
  readonly windSpeed: number;
  readonly windDirection: number;
  readonly precipitation: number;
}

export interface HourForecast {
  readonly time: string;
  readonly temperature: number;
  readonly code: number;
  readonly isDay: boolean;
  readonly precipitationChance: number | null;
}

export interface DayForecast {
  readonly date: string;
  readonly code: number;
  readonly high: number;
  readonly low: number;
  readonly precipitationChance: number | null;
  readonly sunrise: string;
  readonly sunset: string;
}

export interface Forecast {
  readonly current: CurrentConditions;
  readonly hourly: readonly HourForecast[];
  readonly daily: readonly DayForecast[];
}

/**
 * The service couldn't be reached, answered with an error, or sent something unexpected.
 */
export class WeatherServiceError extends Error {
  override name = 'WeatherServiceError';
}

export type FetchFunction = (url: URL, init: RequestInit) => Promise<Response>;

/**
 * Coordinates to two decimal places, about a kilometre, which is plenty for a forecast and sends no more about where
 * someone is than needed.
 */
export function roundCoordinates({latitude, longitude}: Coordinates): Coordinates {
  const round = (value: number): number => Math.round(value * 100) / 100;
  return {latitude: round(latitude), longitude: round(longitude)};
}

export function forecastUrl(coordinates: Coordinates): URL {
  const {latitude, longitude} = roundCoordinates(coordinates);
  const url = new URL(FORECAST_URL);
  url.search = new URLSearchParams({
    latitude: String(latitude),
    longitude: String(longitude),
    current:
      'temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,is_day,wind_speed_10m,wind_direction_10m,precipitation',
    hourly: 'temperature_2m,weather_code,is_day,precipitation_probability',
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset',
    timezone: 'auto',
    forecast_days: '7',
  }).toString();
  return url;
}

export function searchUrl(name: string, language: string): URL {
  const url = new URL(GEOCODING_URL);
  url.search = new URLSearchParams({name, count: '8', language, format: 'json'}).toString();
  return url;
}

/**
 * The forecast, as Open-Meteo sends it. Parse it with `parseForecast`. The raw response is what's kept, so a
 * stored forecast is checked the same way as a new one.
 */
export async function fetchForecast(
  coordinates: Coordinates,
  signal: AbortSignal,
  fetcher: FetchFunction = fetch,
): Promise<unknown> {
  return getJson(forecastUrl(coordinates), signal, fetcher);
}

export async function searchPlaces(
  name: string,
  language: string,
  signal: AbortSignal,
  fetcher: FetchFunction = fetch,
): Promise<Place[]> {
  return parsePlaces(await getJson(searchUrl(name, language), signal, fetcher));
}

/**
 * A service's JSON answer, with a `WeatherServiceError` naming the service when it can't be reached or answers badly.
 */
export async function getJson(
  url: URL,
  signal: AbortSignal,
  fetcher: FetchFunction,
  service = 'Open-Meteo',
): Promise<unknown> {
  let response: Response;
  try {
    response = await fetcher(url, {signal: AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)])});
  } catch (error) {
    if (signal.aborted) {
      throw error;
    }
    throw new WeatherServiceError(`${service} could not be reached.`, {cause: error});
  }
  if (!response.ok) {
    throw new WeatherServiceError(`${service} answered ${response.status}.`);
  }
  try {
    return await response.json();
  } catch (error) {
    throw new WeatherServiceError(`${service} sent something that is not JSON.`, {cause: error});
  }
}

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;
const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
export const isString = (value: unknown): value is string => typeof value === 'string';

function numberAt(record: Record<string, unknown>, key: string): number {
  const value = record[key];
  if (!isNumber(value)) {
    throw new WeatherServiceError(`Expected a number for ${key}.`);
  }
  return value;
}

function stringAt(record: Record<string, unknown>, key: string): string {
  const value = record[key];
  if (!isString(value)) {
    throw new WeatherServiceError(`Expected text for ${key}.`);
  }
  return value;
}

/**
 * A column of values, one per row. Chances of rain can be missing for some hours, so those may be `null`.
 */
function columnAt<T>(record: Record<string, unknown>, key: string, length: number, check: (v: unknown) => v is T): T[] {
  const value = record[key];
  if (!Array.isArray(value) || value.length !== length || !value.every(check)) {
    throw new WeatherServiceError(`Expected ${length} values for ${key}.`);
  }
  return value;
}

const isNumberOrNull = (value: unknown): value is number | null => value === null || isNumber(value);

export function parseForecast(value: unknown): Forecast {
  if (!isRecord(value) || !isRecord(value.current) || !isRecord(value.hourly) || !isRecord(value.daily)) {
    throw new WeatherServiceError('Expected a forecast.');
  }
  const {current, hourly, daily} = value;

  const hours = hourly.time;
  if (!Array.isArray(hours) || !hours.every(isString)) {
    throw new WeatherServiceError('Expected hourly times.');
  }
  const hourTemperatures = columnAt(hourly, 'temperature_2m', hours.length, isNumber);
  const hourCodes = columnAt(hourly, 'weather_code', hours.length, isNumber);
  const hourDays = columnAt(hourly, 'is_day', hours.length, isNumber);
  const hourChances = columnAt(hourly, 'precipitation_probability', hours.length, isNumberOrNull);

  const days = daily.time;
  if (!Array.isArray(days) || !days.every(isString)) {
    throw new WeatherServiceError('Expected daily dates.');
  }
  const dayCodes = columnAt(daily, 'weather_code', days.length, isNumber);
  const highs = columnAt(daily, 'temperature_2m_max', days.length, isNumber);
  const lows = columnAt(daily, 'temperature_2m_min', days.length, isNumber);
  const dayChances = columnAt(daily, 'precipitation_probability_max', days.length, isNumberOrNull);
  const sunrises = columnAt(daily, 'sunrise', days.length, isString);
  const sunsets = columnAt(daily, 'sunset', days.length, isString);

  return {
    current: {
      time: stringAt(current, 'time'),
      temperature: numberAt(current, 'temperature_2m'),
      feelsLike: numberAt(current, 'apparent_temperature'),
      humidity: numberAt(current, 'relative_humidity_2m'),
      code: numberAt(current, 'weather_code'),
      isDay: numberAt(current, 'is_day') === 1,
      windSpeed: numberAt(current, 'wind_speed_10m'),
      windDirection: numberAt(current, 'wind_direction_10m'),
      precipitation: numberAt(current, 'precipitation'),
    },
    hourly: hours.map((time, i) => ({
      time,
      temperature: hourTemperatures[i] ?? 0,
      code: hourCodes[i] ?? 0,
      isDay: hourDays[i] === 1,
      precipitationChance: hourChances[i] ?? null,
    })),
    daily: days.map((date, i) => ({
      date,
      code: dayCodes[i] ?? 0,
      high: highs[i] ?? 0,
      low: lows[i] ?? 0,
      precipitationChance: dayChances[i] ?? null,
      sunrise: sunrises[i] ?? '',
      sunset: sunsets[i] ?? '',
    })),
  };
}

/**
 * Places from a search. A search that finds nothing has no `results` at all. Entries missing what's needed are
 * skipped.
 */
export function parsePlaces(value: unknown): Place[] {
  if (!isRecord(value)) {
    throw new WeatherServiceError('Expected search results.');
  }
  const results = value.results ?? [];
  if (!Array.isArray(results)) {
    throw new WeatherServiceError('Expected a list of places.');
  }

  return results.flatMap((result: unknown): Place[] => {
    if (!isRecord(result) || !isNumber(result.id) || !isString(result.name)) {
      return [];
    }
    if (!isNumber(result.latitude) || !isNumber(result.longitude)) {
      return [];
    }
    const detail = [result.admin1, result.country].filter(isString).join(', ');
    return [
      {id: `geo:${result.id}`, name: result.name, detail, latitude: result.latitude, longitude: result.longitude},
    ];
  });
}
