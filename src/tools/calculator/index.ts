import type {MountedTool} from '@tools/types';
import type {CalculatorMode} from './calculatorUIClass';

import './calculator.css';
import markup from './calculator.html?raw';
import {Calculator} from './calculatorClass';
import {CalculatorUI} from './calculatorUIClass';

const VIEW_CHOICES: readonly {value: CalculatorMode; label: string}[] = [
  {value: 'basic', label: 'Basic'},
  {value: 'scientific', label: 'Scientific'},
];

export function mount(host: HTMLElement): MountedTool {
  host.innerHTML = markup;

  const root = host.querySelector<HTMLElement>('.calculator');
  if (!root) {
    throw new Error('Cannot mount the calculator: its markup has no ".calculator" element.');
  }

  const ui = new CalculatorUI(new Calculator(), root);

  return {
    options: [
      {
        id: 'view',
        label: 'View',
        choices: VIEW_CHOICES,
        value: () => ui.getMode(),
        select: (value) => {
          const choice = VIEW_CHOICES.find((candidate) => candidate.value === value);
          if (choice) ui.setMode(choice.value);
        },
      },
    ],
    destroy: () => ui.destroy(),
  };
}
