import type {ToolDefinition} from './types';

import calculatorIcon from './calculator/icon.svg?raw';
import compassIcon from './compass/icon.svg?raw';
import levelIcon from './level/icon.svg?raw';
import notepadIcon from './notepad/icon.svg?raw';
import timerIcon from './timer/icon.svg?raw';
import weatherIcon from './weather/icon.svg?raw';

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
  {
    id: 'timer',
    name: 'Timer',
    icon: timerIcon,
    load: () => import('./timer'),
  },
  {
    id: 'compass',
    name: 'Compass',
    icon: compassIcon,
    load: () => import('./compass'),
  },
  {
    id: 'level',
    name: 'Level',
    icon: levelIcon,
    load: () => import('./level'),
  },
  {
    id: 'weather',
    name: 'Weather',
    icon: weatherIcon,
    load: () => import('./weather'),
  },
];
