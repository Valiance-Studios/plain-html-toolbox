import type {ToolDefinition} from './types';

import calculatorIcon from './calculator/icon.svg?raw';
import notepadIcon from './notepad/icon.svg?raw';

/**
 * Every tool in the toolbox, in the order the panel lists them. The first is the default.
 * Each tool's code loads only when it's first shown.
 */
export const TOOLS: readonly ToolDefinition[] = [
  {
    id: 'calculator',
    name: 'Calculator',
    icon: calculatorIcon,
    load: () => import('./calculator'),
  },
  {
    id: 'notepad',
    name: 'Notepad',
    icon: notepadIcon,
    load: () => import('./notepad'),
  },
];
