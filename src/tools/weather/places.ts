/**
 * Saved places, and finding the device's location. Only the place list touches storage, through the UI.
 */
import type {Coordinates, Place} from './openMeteo';

import {roundCoordinates} from './openMeteo';

export const HERE_ID = 'here';

/**
 * The device's location until BigDataCloud names it, or if it can't.
 */
export const HERE_NAME = 'My location';
export const MAX_PLACES = 12;

const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

export function isPlace(value: unknown): value is Place {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const {id, name, detail, latitude, longitude} = value as Record<string, unknown>;
  return (
    typeof id === 'string' &&
    typeof name === 'string' &&
    typeof detail === 'string' &&
    isNumber(latitude) &&
    Math.abs(latitude) <= 90 &&
    isNumber(longitude) &&
    Math.abs(longitude) <= 180
  );
}

export function parsePlaceList(value: unknown): Place[] {
  return Array.isArray(value) ? value.filter(isPlace) : [];
}

/**
 * Adds a place to the front of the list, or moves it there if it's already saved, keeping at most `MAX_PLACES`.
 */
export function rememberPlace(places: readonly Place[], place: Place): Place[] {
  return [place, ...places.filter((saved) => saved.id !== place.id)].slice(0, MAX_PLACES);
}

export function forgetPlace(places: readonly Place[], id: string): Place[] {
  return places.filter((place) => place.id !== id);
}

/**
 * A place for the device's location. Its coordinates are rounded before they're kept or sent anywhere.
 */
export function herePlace(coordinates: Coordinates): Place {
  return {id: HERE_ID, name: HERE_NAME, detail: '', ...roundCoordinates(coordinates)};
}

export type LocationProblem = 'denied' | 'unavailable' | 'unsupported';

export class LocationError extends Error {
  override name = 'LocationError';
  readonly problem: LocationProblem;

  constructor(problem: LocationProblem) {
    super(`Location ${problem}.`);
    this.problem = problem;
  }
}

/**
 * The device's location. The browser asks for permission the first time, so call it from a press.
 */
export function locate(geolocation: Geolocation | undefined = navigator.geolocation): Promise<Coordinates> {
  if (!geolocation) {
    return Promise.reject(new LocationError('unsupported'));
  }

  return new Promise((resolve, reject) => {
    geolocation.getCurrentPosition(
      (position) => resolve({latitude: position.coords.latitude, longitude: position.coords.longitude}),
      (error) => reject(new LocationError(error.code === error.PERMISSION_DENIED ? 'denied' : 'unavailable')),
      // A position from the last 10 minutes is close enough, and low accuracy is quicker and kinder to the battery.
      {enableHighAccuracy: false, maximumAge: 10 * 60_000, timeout: 20_000},
    );
  });
}

/**
 * Whether a place is the device's location and still has no name of its own.
 */
export function isUnnamedHere(place: Place): boolean {
  return place.id === HERE_ID && place.name === HERE_NAME;
}
