import '@shell/toolbox.css';
import {requireElement} from '@lib/dom';
import {ColorSchemeController} from '@shell/colorScheme';
import {createFileAccess} from '@shell/files';
import {createIndexedDBBackend} from '@shell/indexedDBBackend';
import {createPreferenceStore} from '@shell/storage';
import {Toolbox} from '@shell/toolbox';
import {ToolboxPanel} from '@shell/toolboxPanel';
import {TOOLS} from '@tools/registry';

const store = createPreferenceStore();
const colorScheme = new ColorSchemeController(store);
const toolbox = new Toolbox(
  TOOLS,
  {
    stage: requireElement(document, '.toolbox__stage'),
    title: requireElement(document, '.toolbox__title'),
  },
  store,
  {
    // Tools' data. Another backend that implements StorageBackend can replace this one.
    storage: createIndexedDBBackend(),
    files: createFileAccess(),
  },
);

new ToolboxPanel(requireElement(document, '.toolbox__panel'), toolbox, colorScheme);

// Enter and Space on the bar's buttons should press them, not reach a tool's keyboard shortcuts.
requireElement<HTMLElement>(document, '.toolbox__bar').addEventListener('keydown', (event) => {
  if (event.key === 'Enter' || event.key === ' ') {
    event.stopPropagation();
  }
});

void toolbox.start();
