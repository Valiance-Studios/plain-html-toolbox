import '@shell/toolbox.css';
import {ColorSchemeController} from '@shell/colorScheme';
import {createFileAccess} from '@shell/files';
import {createIndexedDBBackend} from '@shell/indexedDBBackend';
import {createPreferenceStore} from '@shell/storage';
import {Toolbox} from '@shell/toolbox';
import {ToolboxPanel} from '@shell/toolboxPanel';
import {TOOLS} from '@tools/registry';

function requireElement<T extends Element>(selector: string): T {
  const element = document.querySelector<T>(selector);
  if (!element) {
    throw new Error(`Cannot start the toolbox: "${selector}" query returned null.`);
  }

  return element;
}

const store = createPreferenceStore();
const colorScheme = new ColorSchemeController(store);
const toolbox = new Toolbox(
  TOOLS,
  {
    stage: requireElement('.toolbox__stage'),
    title: requireElement('.toolbox__title'),
  },
  store,
  {
    // Tools' data. Another backend that implements StorageBackend can replace this one.
    storage: createIndexedDBBackend(),
    files: createFileAccess(),
  },
);

new ToolboxPanel(requireElement('.toolbox__panel'), toolbox, colorScheme);

// Enter and Space on the bar's buttons should press them, not reach a tool's keyboard shortcuts.
requireElement<HTMLElement>('.toolbox__bar').addEventListener('keydown', (event) => {
  if (event.key === 'Enter' || event.key === ' ') {
    event.stopPropagation();
  }
});

void toolbox.start();
