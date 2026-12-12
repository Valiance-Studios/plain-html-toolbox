import type {MemoryBackend} from '@shell/testDoubles';
import type {FetchFunction} from './openMeteo';
import type {WeatherDependencies} from './weatherUIClass';

import {afterEach, beforeEach, describe, expect, it, vi} from 'vite-plus/test';
import {createMemoryBackend} from '@shell/testDoubles';
import {createToolStore} from '@shell/toolStore';
import {sampleForecastResponse, samplePlaceNameResponse, sampleSearchResponse} from './testForecast';
import markup from './weather.html?raw';
import {MESSAGES, STALE_AFTER_MS, WeatherUI} from './weatherUIClass';

const BERLIN = {latitude: 52.520_08, longitude: 13.404_95};

describe('Weather', () => {
  let host: HTMLElement;
  let backend: MemoryBackend;
  let ui: WeatherUI | undefined;
  let time: number;
  let fetcher: ReturnType<typeof vi.fn<FetchFunction>>;
  let geolocation: Geolocation;

  const query = <T extends Element>(selector: string): T => host.querySelector(selector) as T;
  const text = (selector: string): string | null | undefined => query(selector)?.textContent;
  const status = (): string | null | undefined => text('.weather__status');

  const mountWeather = async (dependencies: Partial<WeatherDependencies> = {}): Promise<void> => {
    host.innerHTML = markup;
    ui = new WeatherUI(query('.weather'), createToolStore(backend, 'weather'), {
      fetch: fetcher,
      geolocation,
      now: () => time,
      language: 'en-US',
      ...dependencies,
    });
    await vi.waitFor(() => expect(text('.weather__place-name')).not.toBe(''));
    await Promise.resolve();
  };

  /**
   * Answers forecasts, searches, and place names from the samples, by the URL's host.
   */
  const answerFromSamples = (): void => {
    fetcher.mockImplementation((url) => {
      if (url.host.startsWith('geocoding')) {
        return Promise.resolve(Response.json(sampleSearchResponse()));
      }
      if (url.host === 'api.bigdatacloud.net') {
        return Promise.resolve(Response.json(samplePlaceNameResponse()));
      }
      return Promise.resolve(Response.json(sampleForecastResponse()));
    });
  };

  const forecastCalls = (): URL[] =>
    fetcher.mock.calls.map(([url]) => url).filter((url) => url.host === 'api.open-meteo.com');

  const useLocation = async (): Promise<void> => {
    query<HTMLButtonElement>('.weather__welcome [data-action="locate"]').click();
    await vi.waitFor(() => expect(query<HTMLElement>('.weather__forecast').hidden).toBe(false));
  };

  beforeEach(() => {
    host = document.createElement('div');
    document.body.append(host);
    backend = createMemoryBackend();
    time = Date.UTC(2026, 11, 12, 13, 15);
    fetcher = vi.fn<FetchFunction>();
    answerFromSamples();
    geolocation = {
      getCurrentPosition: (success: PositionCallback) =>
        success({coords: BERLIN, timestamp: time} as unknown as GeolocationPosition),
    } as Geolocation;
    // jsdom has no popovers.
    HTMLElement.prototype.hidePopover = () => {};
  });

  afterEach(() => {
    ui?.destroy();
    host.remove();
  });

  it('starts by asking for a place, and fetches nothing', async () => {
    await mountWeather();
    expect(query<HTMLElement>('.weather__welcome').hidden).toBe(false);
    expect(query<HTMLElement>('.weather__forecast').hidden).toBe(true);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('shows the forecast for the device’s location, sending rounded coordinates', async () => {
    await mountWeather();
    await useLocation();

    const url = forecastCalls()[0];
    expect(url?.searchParams.get('latitude')).toBe('52.52');
    expect(url?.searchParams.get('longitude')).toBe('13.4');
    expect(text('.weather__temperature')).toBe('68°F');
    expect(text('.weather__condition')).toBe('Partly cloudy');
    expect(text('.weather__wind')).toBe('10 mph W');
    expect(host.querySelectorAll('.weather__hour')).toHaveLength(24);
    expect(text('.weather__hour-time')).toBe('Now');
    expect(host.querySelectorAll('.weather__day')).toHaveLength(7);
    expect(text('.weather__day-name')).toBe('Today');
    expect(status()).toMatch(/^Updated /);
  });

  it('names the device’s location through BigDataCloud, sending rounded coordinates', async () => {
    await mountWeather();
    await useLocation();
    await vi.waitFor(() => expect(text('.weather__place-name')).toBe('Berlin'));

    const url = fetcher.mock.calls.map(([called]) => called).find((called) => called.host === 'api.bigdatacloud.net');
    expect(url?.searchParams.get('latitude')).toBe('52.52');
    expect(url?.searchParams.get('longitude')).toBe('13.4');
    expect(url?.searchParams.get('localityLanguage')).toBe('en');
    await vi.waitFor(() =>
      expect(backend.records.get('weather:places')).toEqual([
        expect.objectContaining({id: 'here', name: 'Berlin', detail: 'Germany'}),
      ]),
    );
  });

  it('keeps calling the location “My location” when it cannot be named', async () => {
    fetcher.mockImplementation((url) =>
      url.host === 'api.bigdatacloud.net'
        ? Promise.reject(new TypeError('Failed to fetch'))
        : Promise.resolve(Response.json(sampleForecastResponse())),
    );
    await mountWeather();
    await useLocation();
    await vi.waitFor(() => expect(fetcher.mock.calls.some(([url]) => url.host === 'api.bigdatacloud.net')).toBe(true));
    await Promise.resolve();
    expect(text('.weather__place-name')).toBe('My location');
    expect(text('.weather__condition')).toBe('Partly cloudy');
    expect(status()).toMatch(/^Updated /);
  });

  it('switches units without fetching again', async () => {
    await mountWeather();
    await useLocation();
    ui?.setUnits('metric');
    expect(text('.weather__temperature')).toBe('20°C');
    expect(forecastCalls()).toHaveLength(1);
  });

  it('says when the location is refused', async () => {
    geolocation = {
      getCurrentPosition: (_: PositionCallback, fail?: PositionErrorCallback | null) =>
        fail?.({code: 1, PERMISSION_DENIED: 1} as GeolocationPositionError),
    } as Geolocation;
    await mountWeather();
    query<HTMLButtonElement>('.weather__welcome [data-action="locate"]').click();
    await vi.waitFor(() => expect(status()).toBe(MESSAGES.locationDenied));
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('searches, chooses a result, and remembers it', async () => {
    await mountWeather();
    query<HTMLInputElement>('.weather__search-input').value = 'Paris';
    query<HTMLFormElement>('.weather__search').requestSubmit();
    await vi.waitFor(() => expect(host.querySelectorAll('.weather__results li')).toHaveLength(2));
    expect(text('.weather__results .weather__place-detail')).toBe('Île-de-France, France');

    query<HTMLButtonElement>('.weather__results .weather__place').click();
    await vi.waitFor(() => expect(query<HTMLElement>('.weather__forecast').hidden).toBe(false));
    expect(text('.weather__place-name')).toBe('Paris');
    await vi.waitFor(() => expect(backend.records.get('weather:current')).toBe('geo:2988507'));
    expect(backend.records.get('weather:places')).toEqual([expect.objectContaining({id: 'geo:2988507'})]);
  });

  it('says when a search finds nothing', async () => {
    await mountWeather();
    fetcher.mockResolvedValue(Response.json({generationtime_ms: 1}));
    query<HTMLInputElement>('.weather__search-input').value = 'Zzqqxx';
    query<HTMLFormElement>('.weather__search').requestSubmit();
    await vi.waitFor(() => expect(text('.weather__search-status')).toBe(MESSAGES.noResults('Zzqqxx')));
  });

  it('shows the saved forecast at once, offline, and says it is out of date', async () => {
    await mountWeather();
    await useLocation();
    ui?.destroy();

    time += STALE_AFTER_MS;
    fetcher.mockRejectedValue(new TypeError('Failed to fetch'));
    await mountWeather();
    expect(query<HTMLElement>('.weather__forecast').hidden).toBe(false);
    expect(text('.weather__temperature')).toBe('68°F');
    await vi.waitFor(() => expect(status()).toMatch(/^Couldn't update\. Showing the forecast from /));
  });

  it('does not fetch again while the saved forecast is fresh', async () => {
    await mountWeather();
    await useLocation();
    ui?.destroy();
    time += STALE_AFTER_MS - 1;
    await mountWeather();
    expect(forecastCalls()).toHaveLength(1);
  });

  it('says when it cannot reach Open-Meteo and has nothing saved', async () => {
    fetcher.mockRejectedValue(new TypeError('Failed to fetch'));
    await mountWeather();
    query<HTMLButtonElement>('.weather__welcome [data-action="locate"]').click();
    await vi.waitFor(() => expect(status()).toBe(MESSAGES.offline));
  });

  it('forgets a saved place', async () => {
    await mountWeather();
    await useLocation();
    query('.weather__popover').dispatchEvent(Object.assign(new Event('beforetoggle'), {newState: 'open'}));
    query<HTMLButtonElement>('.weather__saved .weather__remove').click();
    expect(host.querySelectorAll('.weather__saved li')).toHaveLength(0);
    await vi.waitFor(() => expect(backend.records.get('weather:places')).toEqual([]));
  });
});
