import type {FetchFunction} from './openMeteo';

import {describe, expect, it, vi} from 'vite-plus/test';
import {
  fetchForecast,
  forecastUrl,
  parseForecast,
  parsePlaces,
  roundCoordinates,
  searchPlaces,
  WeatherServiceError,
} from './openMeteo';

import {
  conditionOf,
  defaultUnits,
  formattersFor,
  iconId,
  temperatureSpan,
  timeFormattersFor,
  upcomingHours,
  wallClock,
  windFrom,
} from './conditions';

import {forgetPlace, herePlace, isPlace, locate, LocationError, MAX_PLACES, rememberPlace} from './places';
import {sampleForecastResponse, sampleSearchResponse} from './testForecast';

const respond = (body: unknown, status = 200): FetchFunction =>
  vi.fn<FetchFunction>().mockResolvedValue(new Response(JSON.stringify(body), {status}));

describe('Open-Meteo', () => {
  it('rounds coordinates to about a kilometre before sending them', () => {
    expect(roundCoordinates({latitude: 52.520_08, longitude: 13.404_95})).toEqual({latitude: 52.52, longitude: 13.4});
    const url = forecastUrl({latitude: 52.520_08, longitude: 13.404_95});
    expect(url.origin).toBe('https://api.open-meteo.com');
    expect(url.searchParams.get('latitude')).toBe('52.52');
    expect(url.searchParams.get('longitude')).toBe('13.4');
    expect(url.searchParams.get('timezone')).toBe('auto');
  });

  it('parses a forecast', () => {
    const forecast = parseForecast(sampleForecastResponse());
    expect(forecast.current).toMatchObject({temperature: 20, code: 2, isDay: true, windDirection: 270});
    expect(forecast.hourly).toHaveLength(48);
    expect(forecast.hourly[15]?.precipitationChance).toBeNull();
    expect(forecast.daily[0]).toMatchObject({date: '2026-12-12', high: 21, low: 11, sunrise: '2026-12-12T08:07'});
  });

  it('rejects a forecast with missing or mismatched values', () => {
    const missing = sampleForecastResponse();
    delete (missing.current as Record<string, unknown>).temperature_2m;
    expect(() => parseForecast(missing)).toThrow(WeatherServiceError);

    const short = sampleForecastResponse();
    (short.daily as Record<string, unknown>).temperature_2m_max = [1, 2];
    expect(() => parseForecast(short)).toThrow(WeatherServiceError);

    expect(() => parseForecast('nope')).toThrow(WeatherServiceError);
  });

  it('parses search results, skipping incomplete ones', () => {
    const places = parsePlaces(sampleSearchResponse());
    expect(places).toHaveLength(2);
    expect(places[0]).toEqual({
      id: 'geo:2988507',
      name: 'Paris',
      detail: 'Île-de-France, France',
      latitude: 48.85341,
      longitude: 2.3488,
    });
    expect(parsePlaces({generationtime_ms: 1})).toEqual([]);
  });

  it('searches in the reader’s language', async () => {
    const fetcher = respond(sampleSearchResponse());
    await searchPlaces('Paris', 'fr', new AbortController().signal, fetcher);
    const url = vi.mocked(fetcher).mock.calls[0]?.[0];
    expect(url?.searchParams.get('name')).toBe('Paris');
    expect(url?.searchParams.get('language')).toBe('fr');
  });

  it('reports a service error, an unreachable service, and something that is not JSON', async () => {
    const signal = new AbortController().signal;
    await expect(fetchForecast({latitude: 0, longitude: 0}, signal, respond({}, 500))).rejects.toThrow(
      WeatherServiceError,
    );
    const offline = vi.fn<FetchFunction>().mockRejectedValue(new TypeError('Failed to fetch'));
    await expect(fetchForecast({latitude: 0, longitude: 0}, signal, offline)).rejects.toThrow(WeatherServiceError);
    const garbled = vi.fn<FetchFunction>().mockResolvedValue(new Response('<html>'));
    await expect(fetchForecast({latitude: 0, longitude: 0}, signal, garbled)).rejects.toThrow(WeatherServiceError);
  });
});

describe('conditions', () => {
  it('names weather codes and picks icons, with night versions for clear skies', () => {
    expect(conditionOf(61).label).toBe('Light rain');
    expect(conditionOf(1234).label).toBe('Unknown');
    expect(iconId(0, true)).toBe('weather-icon-clear');
    expect(iconId(2, false)).toBe('weather-icon-partly-night');
    expect(iconId(61, false)).toBe('weather-icon-rain');
  });

  it('defaults to imperial units only where they are used', () => {
    expect(defaultUnits('en-US')).toBe('imperial');
    expect(defaultUnits('en')).toBe('imperial');
    expect(defaultUnits('en-GB')).toBe('metric');
    expect(defaultUnits('de')).toBe('metric');
    expect(defaultUnits('not a locale!')).toBe('metric');
  });

  it('converts and formats units', () => {
    const metric = formattersFor('metric', 'en-US');
    const imperial = formattersFor('imperial', 'en-US');
    expect(metric.temperature(20)).toBe('20°C');
    expect(imperial.temperature(20)).toBe('68°F');
    expect(metric.shortTemperature(-0.4)).toBe('0°');
    expect(imperial.speed(16.09344)).toBe('10 mph');
    expect(metric.speed(16)).toBe('16 km/h');
    expect(imperial.precipitation(25.4)).toBe('1 in');
    expect(metric.percent(65)).toBe('65%');
  });

  it('names where the wind comes from', () => {
    expect(windFrom(0)).toBe('N');
    expect(windFrom(270)).toBe('W');
    expect(windFrom(350)).toBe('N');
  });

  it('starts the next hours at the one under way', () => {
    const hours = upcomingHours(parseForecast(sampleForecastResponse()));
    expect(hours).toHaveLength(24);
    expect(hours[0]?.time).toBe('2026-12-12T14:00');
  });

  it('finds the week’s range', () => {
    expect(temperatureSpan(parseForecast(sampleForecastResponse()).daily)).toEqual({low: -2, high: 25});
  });

  it('shows the place’s own local time, wherever the reader is', () => {
    expect(wallClock('2026-12-12T14:15').toISOString()).toBe('2026-12-12T14:15:00.000Z');
    const times = timeFormattersFor('en-US');
    expect(times.hour('2026-12-12T14:00')).toBe('2 PM');
    expect(times.weekday('2026-12-12')).toBe('Sat');
  });
});

describe('places', () => {
  const place = (id: string): ReturnType<typeof herePlace> => ({id, name: id, detail: '', latitude: 1, longitude: 2});

  it('keeps the latest place first, without duplicates, up to a limit', () => {
    let places = [place('a'), place('b')];
    places = rememberPlace(places, place('b'));
    expect(places.map((p) => p.id)).toEqual(['b', 'a']);
    for (let i = 0; i < 20; i++) {
      places = rememberPlace(places, place(`p${i}`));
    }
    expect(places).toHaveLength(MAX_PLACES);
    expect(forgetPlace(places, 'p19').map((p) => p.id)).not.toContain('p19');
  });

  it('checks saved places', () => {
    expect(isPlace(place('a'))).toBe(true);
    expect(isPlace({...place('a'), latitude: 120})).toBe(false);
    expect(isPlace({id: 'a'})).toBe(false);
  });

  it('rounds the device’s location', () => {
    expect(herePlace({latitude: 52.520_08, longitude: 13.404_95})).toMatchObject({
      id: 'here',
      latitude: 52.52,
      longitude: 13.4,
    });
  });

  it('says why the location could not be found', async () => {
    const refuse = {
      getCurrentPosition: (_: PositionCallback, fail?: PositionErrorCallback | null) =>
        fail?.({code: 1, PERMISSION_DENIED: 1} as GeolocationPositionError),
    } as Geolocation;
    await expect(locate(refuse)).rejects.toEqual(new LocationError('denied'));
    await expect(locate(undefined)).rejects.toEqual(new LocationError('unsupported'));
  });
});
