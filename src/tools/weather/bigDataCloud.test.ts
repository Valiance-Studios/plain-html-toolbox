import type {FetchFunction} from './openMeteo';

import {describe, expect, it, vi} from 'vite-plus/test';
import {namePlace, parsePlaceName, reverseGeocodeUrl} from './bigDataCloud';
import {WeatherServiceError} from './openMeteo';
import {samplePlaceNameResponse} from './testForecast';

const BERLIN = {latitude: 52.520_08, longitude: 13.404_95};

describe('BigDataCloud', () => {
  it('sends coordinates rounded to about a kilometre, and the language', () => {
    const url = reverseGeocodeUrl(BERLIN, 'de');
    expect(url.origin).toBe('https://api.bigdatacloud.net');
    expect(url.searchParams.get('latitude')).toBe('52.52');
    expect(url.searchParams.get('longitude')).toBe('13.4');
    expect(url.searchParams.get('localityLanguage')).toBe('de');
  });

  it('names the city, with its region and country, leaving out a region named like the city', () => {
    expect(parsePlaceName(samplePlaceNameResponse())).toEqual({name: 'Berlin', detail: 'Germany'});
    expect(parsePlaceName({city: 'Paris', principalSubdivision: 'Île-de-France', countryName: 'France'})).toEqual({
      name: 'Paris',
      detail: 'Île-de-France, France',
    });
  });

  it('uses the locality where there is no city', () => {
    expect(parsePlaceName({city: ' ', locality: 'Zermatt', countryName: 'Switzerland'})).toEqual({
      name: 'Zermatt',
      detail: 'Switzerland',
    });
  });

  it('has no name for a place with neither, such as at sea', () => {
    expect(parsePlaceName({city: '', locality: '', countryName: ''})).toBeUndefined();
  });

  it('refuses an answer that is not a place', () => {
    expect(() => parsePlaceName(null)).toThrow(WeatherServiceError);
  });

  it('names BigDataCloud when it answers with an error', async () => {
    const fetcher = vi.fn<FetchFunction>().mockResolvedValue(new Response('', {status: 429}));
    await expect(namePlace(BERLIN, 'en', new AbortController().signal, fetcher)).rejects.toThrow(
      'BigDataCloud answered 429.',
    );
  });
});
