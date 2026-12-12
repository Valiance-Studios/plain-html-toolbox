import type {MountedTool, ToolContext} from '@tools/types';
import type {UnitSystem} from './conditions';

import './weather.css';
import {requireElement} from '@lib/dom';
import {choiceOption} from '@tools/choiceOption';
import markup from './weather.html?raw';
import {WeatherUI} from './weatherUIClass';

const UNIT_CHOICES: readonly {value: UnitSystem; label: string}[] = [
  {value: 'metric', label: '°C, km/h'},
  {value: 'imperial', label: '°F, mph'},
];

export function mount(host: HTMLElement, context: ToolContext): MountedTool {
  host.innerHTML = markup;

  const weather = new WeatherUI(requireElement<HTMLElement>(host, '.weather'), context.store);

  return {
    options: [
      choiceOption({
        id: 'units',
        label: 'Units',
        choices: UNIT_CHOICES,
        value: () => weather.getUnits(),
        select: (units) => weather.setUnits(units),
      }),
    ],
    destroy: () => weather.destroy(),
  };
}
