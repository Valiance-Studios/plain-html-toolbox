import type {MountedTool, ToolContext} from '@tools/types';
import type {TimerMode} from './timerUIClass';

import './timer.css';
import {requireElement} from '@lib/dom';
import {choiceOption} from '@tools/choiceOption';
import markup from './timer.html?raw';
import {TimerUI} from './timerUIClass';

const MODE_CHOICES: readonly {value: TimerMode; label: string}[] = [
  {value: 'countdown', label: 'Timer'},
  {value: 'stopwatch', label: 'Stopwatch'},
];

export function mount(host: HTMLElement, context: ToolContext): MountedTool {
  host.innerHTML = markup;

  const root = requireElement<HTMLElement>(host, '.timer');
  const timer = new TimerUI(root, context.store);

  return {
    options: [
      choiceOption({
        id: 'mode',
        label: 'Mode',
        choices: MODE_CHOICES,
        value: () => timer.getMode(),
        select: (mode) => timer.setMode(mode),
      }),
    ],
    destroy: () => timer.destroy(),
  };
}
