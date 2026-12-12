/**
 * BigDataCloud's free client-side reverse geocoding (https://www.bigdatacloud.com/free-api/free-reverse-geocode-to-city-api),
 * which names the place at some coordinates and needs no account or key. Open-Meteo can only find places by name. No
 * DOM.
 */
import type {Coordinates, FetchFunction} from './openMeteo';

import {getJson, isRecord, isString, roundCoordinates, WeatherServiceError} from './openMeteo';

export const REVERSE_GEOCODING_URL = 'https://api.bigdatacloud.net/data/reverse-geocode-client';

export interface PlaceName {
  readonly name: string;

  /**
   * Where it is, such as "Berlin, Germany", in the same form as a place found by name.
   */
  readonly detail: string;
}

export function reverseGeocodeUrl(coordinates: Coordinates, language: string): URL {
  const {latitude, longitude} = roundCoordinates(coordinates);
  const url = new URL(REVERSE_GEOCODING_URL);
  url.search = new URLSearchParams({
    latitude: String(latitude),
    longitude: String(longitude),
    localityLanguage: language,
  }).toString();
  return url;
}

export async function namePlace(
  coordinates: Coordinates,
  language: string,
  signal: AbortSignal,
  fetcher: FetchFunction = fetch,
): Promise<PlaceName | undefined> {
  return parsePlaceName(await getJson(reverseGeocodeUrl(coordinates, language), signal, fetcher, 'BigDataCloud'));
}

/**
 * The city, or failing that the locality, with its region and country. `undefined` where there's no name, such as at
 * sea.
 */
export function parsePlaceName(value: unknown): PlaceName | undefined {
  if (!isRecord(value)) {
    throw new WeatherServiceError('Expected a place.');
  }
  const text = (key: string): string => {
    const field = value[key];
    return isString(field) ? field.trim() : '';
  };

  const name = text('city') || text('locality');
  if (name === '') {
    return undefined;
  }
  const detail = [text('principalSubdivision'), text('countryName')]
    .filter((part) => part !== '' && part !== name)
    .join(', ');
  return {name, detail};
}
