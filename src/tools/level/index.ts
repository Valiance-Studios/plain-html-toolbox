import type {MountedTool, ToolContext} from '@tools/types';

import './level.css';
import {requireElement} from '@lib/dom';
import markup from './level.html?raw';
import {LevelUI} from './levelUIClass';

export function mount(host: HTMLElement, context: ToolContext): MountedTool {
  host.innerHTML = markup;

  const level = new LevelUI(requireElement<HTMLElement>(host, '.level'), context.store);

  return {
    options: [],
    destroy: () => level.destroy(),
  };
}
