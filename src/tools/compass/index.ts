import type {MountedTool} from '@tools/types';

import './compass.css';
import {requireElement} from '@lib/dom';
import markup from './compass.html?raw';
import {CompassUI} from './compassUIClass';

export function mount(host: HTMLElement): MountedTool {
  host.innerHTML = markup;

  const compass = new CompassUI(requireElement<HTMLElement>(host, '.compass'));

  return {
    options: [],
    destroy: () => compass.destroy(),
  };
}
