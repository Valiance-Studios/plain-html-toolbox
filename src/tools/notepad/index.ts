import type {MountedTool, ToolContext} from '@tools/types';
import type {NotepadFont} from './notepadUIClass';

import './notepad.css';
import {requireElement} from '@lib/dom';
import {choiceOption} from '@tools/choiceOption';
import markup from './notepad.html?raw';
import {NotepadUI} from './notepadUIClass';

const FONT_CHOICES: readonly {value: NotepadFont; label: string}[] = [
  {value: 'sans', label: 'Sans serif'},
  {value: 'mono', label: 'Monospace'},
];

export function mount(host: HTMLElement, context: ToolContext): MountedTool {
  host.innerHTML = markup;

  const root = requireElement<HTMLElement>(host, '.notepad');
  const notepad = new NotepadUI(root, context);

  return {
    options: [
      choiceOption({
        id: 'font',
        label: 'Font',
        choices: FONT_CHOICES,
        value: () => notepad.getFont(),
        select: (font) => notepad.setFont(font),
      }),
    ],
    destroy: () => notepad.destroy(),
  };
}
