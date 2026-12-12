/**
 * Open-Meteo responses for tests, shaped like the real ones.
 */

const pad = (n: number): string => String(n).padStart(2, '0');

/**
 * A forecast for 2026-12-12, with the current time 14:15, 48 hours, and 7 days. Temperatures are in °C.
 */
export function sampleForecastResponse(overrides: {temperature?: number} = {}): Record<string, unknown> {
  const hours = Array.from({length: 48}, (_, i) => `2026-12-${pad(12 + Math.floor(i / 24))}T${pad(i % 24)}:00`);
  const days = Array.from({length: 7}, (_, i) => `2026-12-${pad(12 + i)}`);
  return {
    latitude: 52.52,
    longitude: 13.41,
    timezone: 'Europe/Berlin',
    current: {
      time: '2026-12-12T14:15',
      interval: 900,
      temperature_2m: overrides.temperature ?? 20,
      apparent_temperature: 18,
      relative_humidity_2m: 65,
      weather_code: 2,
      is_day: 1,
      wind_speed_10m: 16.1,
      wind_direction_10m: 270,
      precipitation: 0,
    },
    hourly: {
      time: hours,
      temperature_2m: hours.map((_, i) => 10 + (i % 24)),
      weather_code: hours.map((_, i) => (i % 2 === 0 ? 0 : 61)),
      is_day: hours.map((_, i) => (i % 24 >= 8 && i % 24 < 16 ? 1 : 0)),
      precipitation_probability: hours.map((_, i) => (i === 15 ? null : (i * 5) % 100)),
    },
    daily: {
      time: days,
      weather_code: [2, 61, 71, 3, 0, 45, 95],
      temperature_2m_max: [21, 18, 5, 10, 12, 14, 25],
      temperature_2m_min: [11, 9, -2, 3, 4, 6, 15],
      precipitation_probability_max: [5, 80, 60, null, 0, 20, 90],
      sunrise: days.map((day) => `${day}T08:07`),
      sunset: days.map((day) => `${day}T15:52`),
    },
  };
}

export function sampleSearchResponse(): Record<string, unknown> {
  return {
    results: [
      {
        id: 2988507,
        name: 'Paris',
        latitude: 48.85341,
        longitude: 2.3488,
        country: 'France',
        admin1: 'Île-de-France',
      },
      {id: 4717560, name: 'Paris', latitude: 33.66094, longitude: -95.55551, country: 'United States', admin1: 'Texas'},
      {id: 1, name: 'Broken'},
    ],
    generationtime_ms: 0.5,
  };
}

/**
 * BigDataCloud's answer for Berlin, trimmed to the fields that are read.
 */
export function samplePlaceNameResponse(): Record<string, unknown> {
  return {
    latitude: 52.52,
    longitude: 13.4,
    city: 'Berlin',
    locality: 'Mitte',
    principalSubdivision: 'Berlin',
    countryName: 'Germany',
    countryCode: 'DE',
  };
}
