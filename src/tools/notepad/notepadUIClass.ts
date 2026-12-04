import type {FileAccess, FileType} from '@shell/files';
import type {ToolStore} from '@shell/toolStore';
import type {ToolContext} from '@tools/types';

export type NotepadFont = 'sans' | 'mono';

const STORE_KEYS = {
  text: 'text',
  font: 'font',
} as const;

const TEXT_FILES: readonly FileType[] = [{description: 'Text files', accept: {'text/plain': ['.txt', '.text', '.md']}}];

const EXPORT_NAME = 'notes.txt';

/**
 * How long typing has to pause before the note saves. Switching tools, hiding the page, and leaving it save at once.
 */
export const SAVE_DELAY_MS = 400;

const MESSAGES = {
  saved: 'Saved on this device',
  notKept: "Can't save on this device. Export to keep a copy.",
  saveFailed: "Couldn't save on this device. Export to keep a copy.",
  importFailed: "Couldn't import that file.",
  exportFailed: "Couldn't export the note.",
} as const;

function requireElement<T extends Element>(root: ParentNode, selector: string): T {
  const element = root.querySelector<T>(selector);
  if (!element) {
    throw new Error(`Cannot set up the notepad: "${selector}" query returned null.`);
  }

  return element;
}

function isFont(value: unknown): value is NotepadFont {
  return value === 'sans' || value === 'mono';
}

/**
 * A single note that saves as you type, plus importing and exporting it as a text file.
 *
 * It saves after a pause in typing, and at once when the tool is destroyed or the page is hidden, so switching
 * tools or closing the tab never loses more than nothing. `destroy()` can't wait for the write, but IndexedDB
 * finishes a write once it has started.
 */
export class NotepadUI {
  /**
   * Resolves once the saved note and font have loaded and the note can be edited.
   */
  readonly ready: Promise<void>;

  private root: HTMLElement;
  private store: ToolStore;
  private files: FileAccess;
  private text: HTMLTextAreaElement;
  private status: HTMLElement;
  private dialog: HTMLDialogElement;
  private font: NotepadFont = 'sans';
  private controller = new AbortController();
  private saveTimer: ReturnType<typeof setTimeout> | undefined;
  private canSave = false;
  private hasUnsavedText = false;

  constructor(root: HTMLElement, {store, files}: ToolContext) {
    this.root = root;
    this.store = store;
    this.files = files;
    this.text = requireElement(root, '.notepad__text');
    this.status = requireElement(root, '.notepad__status');
    this.dialog = requireElement(root, '.notepad__dialog');

    this.listen();
    this.ready = this.load();
  }

  getFont(): NotepadFont {
    return this.font;
  }

  setFont(font: NotepadFont): void {
    this.font = font;
    this.root.classList.toggle('notepad--mono', font === 'mono');
    this.store.set(STORE_KEYS.font, font).catch(() => {
      // Still applied for this visit.
    });
  }

  /**
   * Prompts for a text file and puts it in the notepad, after confirming if that would replace a note.
   */
  async importFile(): Promise<void> {
    let file: File | null;
    let contents: string;

    try {
      file = await this.files.open(TEXT_FILES);
      if (!file) return;
      contents = await file.text();
    } catch {
      this.showStatus(MESSAGES.importFailed);
      return;
    }

    if (this.text.value.trim() !== '' && !(await this.confirmReplace(file.name))) return;

    this.text.value = contents;
    this.text.setSelectionRange(0, 0);
    this.text.focus();
    this.showStatus(`Imported ${file.name}`);
    this.markChanged();
    this.save();
  }

  async exportFile(): Promise<void> {
    try {
      const saved = await this.files.save(new Blob([this.text.value], {type: 'text/plain'}), EXPORT_NAME, TEXT_FILES);
      if (saved) this.showStatus(`Exported ${EXPORT_NAME}`);
    } catch {
      this.showStatus(MESSAGES.exportFailed);
    }
  }

  destroy(): void {
    this.save();
    this.controller.abort();
    if (this.dialog.open) this.dialog.close();
  }

  private async load(): Promise<void> {
    try {
      const [text, font] = await Promise.all([this.store.get(STORE_KEYS.text), this.store.get(STORE_KEYS.font)]);
      if (typeof text === 'string') this.text.value = text;
      if (isFont(font)) this.setFont(font);
      this.canSave = true;
    } catch {
      // Saving now could overwrite a note that's stored but couldn't be read, so it's left alone.
      this.showStatus(MESSAGES.notKept);
    }

    if (this.controller.signal.aborted) return;

    this.text.readOnly = false;
    this.text.placeholder = 'Start typing…';
  }

  private listen(): void {
    const {signal} = this.controller;
    const doc = this.root.ownerDocument;
    const win = doc.defaultView ?? window;

    this.text.addEventListener('input', () => this.markChanged(), {signal});

    this.root.addEventListener(
      'click',
      (event) => {
        const action = (event.target as Element).closest<HTMLElement>('[data-action]')?.dataset.action;
        if (action === 'import') void this.importFile();
        if (action === 'export') void this.exportFile();
      },
      {signal},
    );

    win.addEventListener('keydown', (event) => this.handleShortcut(event), {signal});

    // The last chances to save before the page is closed or frozen.
    doc.addEventListener(
      'visibilitychange',
      () => {
        if (doc.visibilityState === 'hidden') this.save();
      },
      {signal},
    );
    win.addEventListener('pagehide', () => this.save(), {signal});
  }

  /**
   * Ctrl+S or ⌘S exports and Ctrl+O or ⌘O imports, instead of saving or opening the page itself.
   */
  private handleShortcut(event: KeyboardEvent): void {
    if (event.defaultPrevented || event.altKey || event.shiftKey || this.dialog.open) return;
    if (!(event.ctrlKey || event.metaKey)) return;

    const key = event.key.toLowerCase();
    if (key === 's') {
      event.preventDefault();
      void this.exportFile();
    } else if (key === 'o') {
      event.preventDefault();
      void this.importFile();
    }
  }

  private confirmReplace(fileName: string): Promise<boolean> {
    requireElement(this.dialog, '.notepad__file-name').textContent = fileName;
    this.dialog.returnValue = '';
    this.dialog.showModal();

    return new Promise((resolve) => {
      this.dialog.addEventListener('close', () => resolve(this.dialog.returnValue === 'replace'), {once: true});
    });
  }

  private markChanged(): void {
    this.hasUnsavedText = true;
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.save(), SAVE_DELAY_MS);
  }

  /**
   * Starts writing the note if it has changed. Doesn't wait, so it can run while the tool or page goes away.
   */
  private save(): void {
    clearTimeout(this.saveTimer);
    if (!this.canSave || !this.hasUnsavedText) return;

    this.hasUnsavedText = false;
    this.store.set(STORE_KEYS.text, this.text.value).then(
      () => {
        if (this.status.textContent === MESSAGES.saveFailed) this.showStatus(MESSAGES.saved);
      },
      () => {
        // Tried again on the next change.
        this.hasUnsavedText = true;
        this.showStatus(MESSAGES.saveFailed);
      },
    );
  }

  private showStatus(message: string): void {
    this.status.textContent = message;
  }
}
