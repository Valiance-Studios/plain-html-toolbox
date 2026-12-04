import type {MountedTool, ToolContext} from '@tools/types';
import type {NotepadFont} from './notepadUIClass';

import './notepad.css';
import markup from './notepad.html?raw';
import {NotepadUI} from './notepadUIClass';

const FONT_CHOICES: readonly {value: NotepadFont; label: string}[] = [
  {value: 'sans', label: 'Sans serif'},
  {value: 'mono', label: 'Monospace'},
];

export function mount(host: HTMLElement, context: ToolContext): MountedTool {
  host.innerHTML = markup;

  const root = host.querySelector<HTMLElement>('.notepad');
  if (!root) {
    throw new Error('Cannot mount the notepad: its markup has no ".notepad" element.');
  }

  const notepad = new NotepadUI(root, context);

  return {
    options: [
      {
        id: 'font',
        label: 'Font',
        choices: FONT_CHOICES,
        value: () => notepad.getFont(),
        select: (value) => {
          const choice = FONT_CHOICES.find((candidate) => candidate.value === value);
          if (choice) notepad.setFont(choice.value);
        },
      },
    ],
    destroy: () => notepad.destroy(),
  };
}
