import type {ToolStore} from '@shell/toolStore';
import type {PlaceName} from './bigDataCloud';
import type {UnitSystem} from './conditions';
import type {FetchFunction, Forecast, Place} from './openMeteo';

import {
  conditionOf,
  defaultUnits,
  formattersFor,
  iconId,
  temperatureSpan,
  timeFormattersFor,
  UNIT_SYSTEMS,
  upcomingHours,
  windFrom,
} from './conditions';

import {requireElement} from '@lib/dom';
import {isOneOf} from '@lib/guards';
import {namePlace} from './bigDataCloud';
import {fetchForecast, parseForecast, searchPlaces, WeatherServiceError} from './openMeteo';
import {forgetPlace, herePlace, isUnnamedHere, locate, LocationError, parsePlaceList, rememberPlace} from './places';

export const STORE_KEYS = {places: 'places', current: 'current', units: 'units', forecast: 'forecast'} as const;

/**
 * A forecast older than this is fetched again when it's shown.
 */
export const STALE_AFTER_MS = 15 * 60_000;

export const MESSAGES = {
  loading: 'Getting the forecast…',
  offline: "Couldn't reach Open-Meteo. Check your connection, then refresh.",
  stale: (time: string) => `Couldn't update. Showing the forecast from ${time}.`,
  updated: (time: string) => `Updated ${time}`,
  searching: 'Searching…',
  noResults: (query: string) => `No places found for “${query}”.`,
  searchFailed: "Couldn't search. Check your connection, then try again.",
  locating: 'Finding your location…',
  locationDenied:
    "Location access was refused. Search for a place instead, or allow location access in your browser's site settings.",
  locationUnavailable: "Couldn't find your location. Search for a place instead.",
  locationUnsupported: "This browser can't share your location. Search for a place instead.",
  unsaved: "This device isn't keeping your places, so they'll be gone when you leave.",
} as const;

interface StoredForecast {
  readonly placeId: string;
  readonly fetchedAt: number;

  /**
   * Open-Meteo's response as it came, checked with `parseForecast` when it's read back.
   */
  readonly data: unknown;
}

function isStoredForecast(value: unknown): value is StoredForecast {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const {placeId, fetchedAt} = value as Record<string, unknown>;
  return typeof placeId === 'string' && typeof fetchedAt === 'number' && Number.isFinite(fetchedAt);
}

export interface WeatherDependencies {
  readonly fetch: FetchFunction;
  readonly geolocation: Geolocation | undefined;
  readonly now: () => number;
  readonly language: string;
}

const defaultDependencies = (): WeatherDependencies => ({
  fetch: (url, init) => fetch(url, init),
  geolocation: navigator.geolocation,
  now: Date.now,
  language: navigator.language,
});

/**
 * The weather: chooses a place, fetches its forecast from Open-Meteo, and shows it. Places, the units, and the last
 * forecast are kept in the tool's store, so the forecast shows at once, even offline, and is refreshed when stale.
 */
export class WeatherUI {
  private readonly controller = new AbortController();
  private readonly root: HTMLElement;
  private readonly store: ToolStore;
  private readonly dependencies: WeatherDependencies;

  private places: Place[] = [];
  private searchResults: Place[] = [];
  private current: Place | undefined;
  private units: UnitSystem;
  private forecast: {readonly placeId: string; readonly fetchedAt: number; readonly forecast: Forecast} | undefined;
  private request: AbortController | undefined;
  private search: AbortController | undefined;
  private loaded = false;

  private readonly elements: WeatherElements;

  constructor(root: HTMLElement, store: ToolStore, dependencies: WeatherDependencies = defaultDependencies()) {
    this.root = root;
    this.store = store;
    this.dependencies = dependencies;
    this.units = defaultUnits(dependencies.language);

    this.elements = findElements(root);

    this.listen();
    void this.load();
  }

  getUnits(): UnitSystem {
    return this.units;
  }

  setUnits(units: UnitSystem): void {
    this.units = units;
    this.save(STORE_KEYS.units, units);
    this.render();
  }

  destroy(): void {
    this.controller.abort();
    this.request?.abort();
    this.search?.abort();
  }

  private async load(): Promise<void> {
    let places: unknown;
    let current: unknown;
    let units: unknown;
    let forecast: unknown;
    try {
      [places, current, units, forecast] = await Promise.all(
        [STORE_KEYS.places, STORE_KEYS.current, STORE_KEYS.units, STORE_KEYS.forecast].map((key) =>
          this.store.get(key),
        ),
      );
    } catch {
      this.showStatus(MESSAGES.unsaved);
    }
    if (this.controller.signal.aborted) {
      return;
    }

    this.places = parsePlaceList(places);
    this.current = this.places.find((place) => place.id === current);
    if (isOneOf(UNIT_SYSTEMS, units)) {
      this.units = units;
    }
    if (isStoredForecast(forecast) && forecast.placeId === this.current?.id) {
      try {
        this.forecast = {...forecast, forecast: parseForecast(forecast.data)};
      } catch {
        // A forecast saved by an older version, or damaged. A new one is fetched below.
      }
    }
    this.loaded = true;
    this.render();
    this.refreshIfStale();
    this.nameIfUnnamed(this.current);
  }

  private listen(): void {
    const {signal} = this.controller;
    const {searchForm, popover, refresh, saved, results} = this.elements;

    for (const button of this.root.querySelectorAll('[data-action="locate"]')) {
      button.addEventListener('click', () => void this.useLocation(), {signal});
    }
    refresh.addEventListener('click', () => void this.refresh(), {signal});
    searchForm.addEventListener(
      'submit',
      (event) => {
        event.preventDefault();
        void this.searchFor(this.elements.searchInput.value.trim());
      },
      {signal},
    );
    popover.addEventListener(
      'beforetoggle',
      (event) => {
        if ((event as ToggleEvent).newState === 'open') {
          this.renderSaved();
        }
      },
      {signal},
    );
    results.addEventListener('click', (event) => this.choosePlaceFrom(event, results), {signal});
    saved.addEventListener('click', (event) => this.choosePlaceFrom(event, saved), {signal});
    document.addEventListener(
      'visibilitychange',
      () => {
        if (document.visibilityState === 'visible') {
          this.refreshIfStale();
        }
      },
      {signal},
    );
  }

  /**
   * Chooses, or for a remove button forgets, the place a list item stands for. Each item keeps its place's id.
   */
  private choosePlaceFrom(event: Event, list: HTMLElement): void {
    const target = event.target as Element;
    const item = target.closest<HTMLElement>('[data-place-id]');
    const id = item?.dataset.placeId;
    if (!id) {
      return;
    }
    if (target.closest('.weather__remove')) {
      this.forget(id);
      return;
    }
    const place =
      list === this.elements.results
        ? this.searchResults.find((result) => result.id === id)
        : this.places.find((p) => p.id === id);
    if (place) {
      this.elements.popover.hidePopover();
      this.choose(place);
    }
  }

  private async searchFor(query: string): Promise<void> {
    if (!query) {
      return;
    }
    this.search?.abort();
    const search = new AbortController();
    this.search = search;
    this.elements.searchStatus.textContent = MESSAGES.searching;
    this.elements.results.replaceChildren();

    try {
      this.searchResults = await searchPlaces(query, this.languageCode(), search.signal, this.dependencies.fetch);
    } catch {
      if (!search.signal.aborted) {
        this.elements.searchStatus.textContent = MESSAGES.searchFailed;
      }
      return;
    }
    if (search.signal.aborted) {
      return;
    }
    this.elements.searchStatus.textContent = this.searchResults.length === 0 ? MESSAGES.noResults(query) : '';
    this.elements.results.replaceChildren(
      ...this.searchResults.map((place) => this.placeItem(this.elements.resultTemplate, place)),
    );
  }

  private async useLocation(): Promise<void> {
    this.elements.popover.hidePopover();
    this.showStatus(MESSAGES.locating);
    try {
      const coordinates = await locate(this.dependencies.geolocation);
      if (!this.controller.signal.aborted) {
        this.choose(herePlace(coordinates));
      }
    } catch (error) {
      const problem = error instanceof LocationError ? error.problem : 'unavailable';
      this.showStatus(
        {
          denied: MESSAGES.locationDenied,
          unavailable: MESSAGES.locationUnavailable,
          unsupported: MESSAGES.locationUnsupported,
        }[problem],
      );
    }
  }

  private choose(place: Place): void {
    this.current = place;
    this.places = rememberPlace(this.places, place);
    this.save(STORE_KEYS.places, this.places);
    this.save(STORE_KEYS.current, place.id);
    if (this.forecast?.placeId !== place.id) {
      this.forecast = undefined;
    }
    this.render();
    void this.refresh();
    this.nameIfUnnamed(place);
  }

  /**
   * The device's location arrives as coordinates, so it's named afterwards. It stays "My location" if that fails.
   */
  private nameIfUnnamed(place: Place | undefined): void {
    if (place && isUnnamedHere(place)) {
      void this.nameHere(place);
    }
  }

  private async nameHere(place: Place): Promise<void> {
    const {signal} = this.controller;
    let name: PlaceName | undefined;
    try {
      name = await namePlace(place, this.languageCode(), signal, this.dependencies.fetch);
    } catch (error) {
      if (!signal.aborted && !(error instanceof WeatherServiceError)) {
        console.error(error);
      }
      return;
    }
    // Skipped if the location moved or was forgotten while it was being named.
    if (!name || signal.aborted || !this.places.includes(place)) {
      return;
    }
    const named: Place = {...place, ...name};
    this.places = this.places.map((saved) => (saved === place ? named : saved));
    this.save(STORE_KEYS.places, this.places);
    if (this.current === place) {
      this.current = named;
    }
    this.render();
    this.renderSaved();
  }

  /**
   * The language to ask for place names in, such as `en`.
   */
  private languageCode(): string {
    return this.dependencies.language.split('-')[0] || 'en';
  }

  private forget(id: string): void {
    this.places = forgetPlace(this.places, id);
    this.save(STORE_KEYS.places, this.places);
    this.renderSaved();
  }

  private refreshIfStale(): void {
    if (!this.current) {
      return;
    }
    const age = this.forecast ? this.dependencies.now() - this.forecast.fetchedAt : Infinity;
    if (age >= STALE_AFTER_MS) {
      void this.refresh();
    }
  }

  private async refresh(): Promise<void> {
    const place = this.current;
    if (!place) {
      return;
    }
    this.request?.abort();
    const request = new AbortController();
    this.request = request;
    if (!this.forecast) {
      this.showStatus(MESSAGES.loading);
    }

    try {
      const data = await fetchForecast(place, request.signal, this.dependencies.fetch);
      const forecast = parseForecast(data);
      if (request.signal.aborted) {
        return;
      }
      const fetchedAt = this.dependencies.now();
      this.forecast = {placeId: place.id, fetchedAt, forecast};
      this.save(STORE_KEYS.forecast, {placeId: place.id, fetchedAt, data} satisfies StoredForecast);
      this.render();
    } catch (error) {
      if (request.signal.aborted) {
        return;
      }
      if (!(error instanceof WeatherServiceError)) {
        console.error(error);
      }
      this.showStatus(this.forecast ? MESSAGES.stale(this.formatFetchedAt(this.forecast.fetchedAt)) : MESSAGES.offline);
    }
  }

  private render(): void {
    if (!this.loaded) {
      return;
    }
    const {welcome, forecast: forecastSection, placeName, refresh} = this.elements;
    placeName.textContent = this.current?.name ?? 'Choose a place';
    welcome.hidden = this.current !== undefined;
    refresh.hidden = this.current === undefined;
    forecastSection.hidden = this.forecast === undefined;
    if (this.forecast) {
      this.renderForecast(this.forecast.forecast);
      this.showStatus(MESSAGES.updated(this.formatFetchedAt(this.forecast.fetchedAt)));
    }
  }

  private renderForecast(forecast: Forecast): void {
    const format = formattersFor(this.units);
    const times = timeFormattersFor();
    const {current} = forecast;
    const today = forecast.daily[0];
    const e = this.elements;

    e.nowIcon.setAttribute('href', `#${iconId(current.code, current.isDay)}`);
    e.temperature.textContent = format.temperature(current.temperature);
    e.condition.textContent = conditionOf(current.code).label;
    e.range.textContent = today
      ? `High ${format.shortTemperature(today.high)} · Low ${format.shortTemperature(today.low)}`
      : '';
    e.feelsLike.textContent = format.temperature(current.feelsLike);
    e.wind.textContent = `${format.speed(current.windSpeed)} ${windFrom(current.windDirection)}`;
    e.humidity.textContent = format.percent(current.humidity);
    e.precipitation.textContent = format.precipitation(current.precipitation);
    e.sunrise.textContent = today ? times.time(today.sunrise) : '';
    e.sunset.textContent = today ? times.time(today.sunset) : '';

    e.hours.replaceChildren(
      ...upcomingHours(forecast).map((hour, index) => {
        const item = cloneItem(e.hourTemplate);
        requireElement(item, '.weather__hour-time').textContent = index === 0 ? 'Now' : times.hour(hour.time);
        setIcon(item, hour.code, hour.isDay);
        requireElement(item, '.weather__hour-temperature').textContent = format.shortTemperature(hour.temperature);
        setChance(item, hour.precipitationChance, format.percent);
        return item;
      }),
    );

    const span = temperatureSpan(forecast.daily);
    const range = span.high - span.low || 1;
    e.days.replaceChildren(
      ...forecast.daily.map((day, index) => {
        const item = cloneItem(e.dayTemplate);
        requireElement(item, '.weather__day-name').textContent = index === 0 ? 'Today' : times.weekday(day.date);
        setIcon(item, day.code, true);
        setChance(item, day.precipitationChance, format.percent);
        requireElement(item, '.weather__day-low').textContent = format.shortTemperature(day.low);
        requireElement(item, '.weather__day-high').textContent = format.shortTemperature(day.high);
        const fill = requireElement<HTMLElement>(item, '.weather__day-fill');
        fill.style.setProperty('--from', String((day.low - span.low) / range));
        fill.style.setProperty('--to', String((day.high - span.low) / range));
        return item;
      }),
    );
  }

  private renderSaved(): void {
    const {saved, savedTitle, savedTemplate} = this.elements;
    saved.replaceChildren(
      ...this.places.map((place) => {
        const item = this.placeItem(savedTemplate, place);
        const choose = requireElement(item, '.weather__place');
        choose.toggleAttribute('aria-current', place.id === this.current?.id);
        requireElement(item, '.weather__remove').setAttribute('aria-label', `Forget ${place.name}`);
        return item;
      }),
    );
    savedTitle.hidden = this.places.length === 0;
  }

  private placeItem(template: HTMLTemplateElement, place: Place): HTMLElement {
    const item = cloneItem(template);
    item.dataset.placeId = place.id;
    requireElement(item, '.weather__place-title').textContent = place.name;
    requireElement(item, '.weather__place-detail').textContent = place.detail;
    return item;
  }

  private formatFetchedAt(time: number): string {
    return new Intl.DateTimeFormat(undefined, {timeStyle: 'short'}).format(time);
  }

  private save(key: string, value: unknown): void {
    if (!this.loaded) {
      return;
    }
    this.store.set(key, value).catch(() => this.showStatus(MESSAGES.unsaved));
  }

  private showStatus(message: string): void {
    this.elements.status.textContent = message;
  }
}

/**
 * The elements the weather fills in, found once.
 */
function findElements(root: HTMLElement) {
  const element = <T extends Element = HTMLElement>(selector: string): T => requireElement<T>(root, selector);
  return {
    placeName: element('.weather__place-name'),
    refresh: element<HTMLButtonElement>('[data-action="refresh"]'),
    popover: element('.weather__popover'),
    searchForm: element<HTMLFormElement>('.weather__search'),
    searchInput: element<HTMLInputElement>('.weather__search-input'),
    searchStatus: element('.weather__search-status'),
    results: element('.weather__results'),
    savedTitle: element('.weather__popover-title'),
    saved: element('.weather__saved'),
    welcome: element('.weather__welcome'),
    forecast: element('.weather__forecast'),
    nowIcon: element<SVGUseElement>('.weather__icon--now use'),
    temperature: element('.weather__temperature'),
    condition: element('.weather__condition'),
    range: element('.weather__range'),
    feelsLike: element('.weather__feels-like'),
    wind: element('.weather__wind'),
    humidity: element('.weather__humidity'),
    precipitation: element('.weather__precipitation'),
    sunrise: element('.weather__sunrise'),
    sunset: element('.weather__sunset'),
    hours: element('.weather__hours'),
    days: element('.weather__days'),
    status: element('.weather__status'),
    hourTemplate: element<HTMLTemplateElement>('.weather__hour-template'),
    dayTemplate: element<HTMLTemplateElement>('.weather__day-template'),
    resultTemplate: element<HTMLTemplateElement>('.weather__result-template'),
    savedTemplate: element<HTMLTemplateElement>('.weather__saved-template'),
  };
}

type WeatherElements = ReturnType<typeof findElements>;

function cloneItem(template: HTMLTemplateElement): HTMLElement {
  return (template.content.cloneNode(true) as DocumentFragment).firstElementChild as HTMLElement;
}

function setIcon(item: HTMLElement, code: number, isDay: boolean): void {
  requireElement(item, '.weather__icon use').setAttribute('href', `#${iconId(code, isDay)}`);
  requireElement(item, '.weather__icon title').textContent = conditionOf(code).label;
}

/**
 * The chance of rain or snow, shown only when it's worth mentioning.
 */
function setChance(item: HTMLElement, chance: number | null, percent: (value: number) => string): void {
  requireElement(item, '.weather__chance').textContent = chance !== null && chance >= 10 ? percent(chance) : '';
}
