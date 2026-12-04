import type {MountedTool} from '@tools/types';
import type {CalculatorMode} from './calculatorUIClass';

import './calculator.css';
import {requireElement} from '@lib/dom';
import {choiceOption} from '@tools/choiceOption';
import markup from './calculator.html?raw';
import {Calculator} from './calculatorClass';
import {CalculatorUI} from './calculatorUIClass';

const VIEW_CHOICES: readonly {value: CalculatorMode; label: string}[] = [
  {value: 'basic', label: 'Basic'},
  {value: 'scientific', label: 'Scientific'},
];

export function mount(host: HTMLElement): MountedTool {
  host.innerHTML = markup;

  const root = requireElement<HTMLElement>(host, '.calculator');
  const ui = new CalculatorUI(new Calculator(), root);

  return {
    options: [
      choiceOption({
        id: 'view',
        label: 'View',
        choices: VIEW_CHOICES,
        value: () => ui.getMode(),
        select: (mode) => ui.setMode(mode),
      }),
    ],
    destroy: () => ui.destroy(),
  };
}
