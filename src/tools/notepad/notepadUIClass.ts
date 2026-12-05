import type {FileAccess, FileType} from '@shell/files';
import type {ToolStore} from '@shell/toolStore';
import type {ToolContext} from '@tools/types';
import type {Note, NoteMode} from './notes';

import {requireElement} from '@lib/dom';
import {isOneOf} from '@lib/guards';
import {createMemoryBackend} from '@shell/memoryBackend';
import {createToolStore} from '@shell/toolStore';
import {ConfirmDialog} from './confirmDialog';
import {renderNoteList} from './noteList';
import {isEmptyNote, NOTE_MODES, NoteLibrary, noteTitle} from './notes';
import {createCanvasRenderer, strokesToPng} from './sketch/renderer';
import {SKETCH_TOOLS, SketchPad} from './sketch/sketchPad';
import {isInkColor, strokesToSvg} from './sketch/strokes';

const NOTEPAD_FONTS = ['sans', 'mono'] as const;
export type NotepadFont = (typeof NOTEPAD_FONTS)[number];

const STORE_KEYS = {
  font: 'font',
} as const;

const TEXT_FILES: readonly FileType[] = [{description: 'Text files', accept: {'text/plain': ['.txt', '.text', '.md']}}];

type ExportFormat = 'text' | 'png' | 'svg';

const EXPORT_FORMATS: Record<ExportFormat, {extension: string; types: readonly FileType[]}> = {
  text: {extension: 'txt', types: TEXT_FILES},
  png: {extension: 'png', types: [{description: 'PNG images', accept: {'image/png': ['.png']}}]},
  svg: {extension: 'svg', types: [{description: 'SVG drawings', accept: {'image/svg+xml': ['.svg']}}]},
};

const MODES: Record<NoteMode, {name: string; newLabel: string; content: string}> = {
  text: {name: 'a text note', newLabel: 'New text note', content: 'text'},
  sketch: {name: 'a sketch', newLabel: 'New sketch', content: 'drawing'},
};

/**
 * How long typing or drawing has to pause before the note saves. Switching notes or tools, hiding the page, and
 * leaving it save at once.
 */
export const SAVE_DELAY_MS = 400;

export const MESSAGES = {
  saved: 'Saved on this device',
  notKept: "Can't save on this device. Export to keep a copy.",
  saveFailed: "Couldn't save on this device. Export to keep a copy.",
  importFailed: "Couldn't import that file.",
  exportFailed: "Couldn't export the note.",
  emptySketch: 'Nothing to export: the sketch is empty.',
  openFailed: "Couldn't open that note.",
  deleteFailed: "Couldn't delete the note.",
} as const;

/**
 * A note's title as a file name, without the characters file systems reject.
 */
function fileName(title: string, extension: string): string {
  // eslint-disable-next-line no-control-regex
  const name = title.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '').trim();
  return `${name || 'Note'}.${extension}`;
}

/**
 * The notepad: text notes and sketches that save as they change, a list for moving between them, and importing and
 * exporting files.
 *
 * It saves after a pause in typing or drawing, and at once when switching notes, when the tool is destroyed, or when
 * the page is hidden, so switching tools or closing the tab loses nothing. `destroy()` can't wait for the write, but
 * IndexedDB finishes a write once it has started.
 */
export class NotepadUI {
  /**
   * Resolves once the notes and font have loaded and the open note can be edited.
   */
  readonly ready: Promise<void>;

  private root: HTMLElement;
  private store: ToolStore;
  private files: FileAccess;
  private library: NoteLibrary | null = null;
  private sketch: SketchPad | null = null;
  private dialog: ConfirmDialog;
  private elements: {
    text: HTMLTextAreaElement;
    status: HTMLElement;
    notesPopover: HTMLElement;
    noteList: HTMLElement;
    noteTemplate: HTMLTemplateElement;
    exportPopover: HTMLElement;
    exportText: HTMLButtonElement;
    exportSketch: HTMLButtonElement;
    modeInputs: readonly HTMLInputElement[];
    sketchArea: HTMLElement;
    surface: HTMLElement;
    canvas: HTMLCanvasElement;
    liveCanvas: HTMLCanvasElement;
    swatches: readonly HTMLElement[];
    undo: HTMLButtonElement;
    redo: HTMLButtonElement;
    clear: HTMLButtonElement;
  };

  private font: NotepadFont = 'sans';
  private controller = new AbortController();
  private themeObserver: MutationObserver | null = null;
  private saveTimer: ReturnType<typeof setTimeout> | undefined;
  private hasUnsavedChanges = false;

  /**
   * What each `data-action` button, and each shortcut, does.
   */
  private actions: Record<string, () => void> = {
    'new-text': () => this.createNote('text'),
    'new-sketch': () => this.createNote('sketch'),
    import: () => void this.importFile(),
    delete: () => void this.deleteNote(),
    'export-text': () => void this.exportNote('text'),
    'export-png': () => void this.exportNote('png'),
    'export-svg': () => void this.exportNote('svg'),
    undo: () => this.sketch?.undo(),
    redo: () => this.sketch?.redo(),
    clear: () => this.sketch?.clear(),
  };

  constructor(root: HTMLElement, {store, files}: ToolContext) {
    this.root = root;
    this.store = store;
    this.files = files;
    this.elements = {
      text: requireElement(root, '.notepad__text'),
      status: requireElement(root, '.notepad__status'),
      notesPopover: requireElement(root, '#notepad-notes'),
      noteList: requireElement(root, '.notepad__note-list'),
      noteTemplate: requireElement(root, '.notepad__note-template'),
      exportPopover: requireElement(root, '#notepad-export'),
      exportText: requireElement(root, '.notepad__export-text'),
      exportSketch: requireElement(root, '.notepad__export-sketch'),
      modeInputs: [...root.querySelectorAll<HTMLInputElement>('.notepad__mode-input')],
      sketchArea: requireElement(root, '.notepad__sketch'),
      surface: requireElement(root, '.notepad__sketch-surface'),
      canvas: requireElement(root, '.notepad__canvas:not(.notepad__canvas--live)'),
      liveCanvas: requireElement(root, '.notepad__canvas--live'),
      swatches: [...root.querySelectorAll<HTMLElement>('.notepad__swatch')],
      undo: requireElement(root, '[data-action="undo"]'),
      redo: requireElement(root, '[data-action="redo"]'),
      clear: requireElement(root, '[data-action="clear"]'),
    };
    this.dialog = new ConfirmDialog(requireElement(root, '.notepad__dialog'), this.controller.signal);

    this.listen();
    this.watchTheme();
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

  destroy(): void {
    this.save();
    this.controller.abort();
    this.themeObserver?.disconnect();
    this.sketch?.destroy();
    this.dialog.close();
  }

  private async load(): Promise<void> {
    let font: unknown;
    try {
      [this.library, font] = await Promise.all([NoteLibrary.load(this.store), this.store.get(STORE_KEYS.font)]);
    } catch {
      // Saving now could overwrite notes that are stored but couldn't be read, so this visit's notes stay in memory.
      this.library = await NoteLibrary.load(createToolStore(createMemoryBackend(), 'notepad'));
      this.showStatus(MESSAGES.notKept);
    }

    if (this.controller.signal.aborted) {
      return;
    }

    if (isOneOf(NOTEPAD_FONTS, font)) {
      this.setFont(font);
    }
    this.showNote();
    this.elements.text.readOnly = false;
    this.elements.text.placeholder = 'Start typing…';
  }

  private listen(): void {
    const {signal} = this.controller;
    const doc = this.root.ownerDocument;
    const win = doc.defaultView ?? window;
    const {text, notesPopover} = this.elements;

    text.addEventListener('input', () => this.markChanged(), {signal});

    this.root.addEventListener(
      'click',
      (event) => {
        const target = event.target as Element;
        const noteId = target.closest<HTMLElement>('[data-note-id]')?.dataset.noteId;
        if (noteId) {
          void this.selectNote(noteId);
          return;
        }

        const action = target.closest<HTMLElement>('[data-action]')?.dataset.action;
        if (action) {
          this.actions[action]?.();
        }
      },
      {signal},
    );

    this.root.addEventListener(
      'change',
      (event) => {
        const input = event.target as HTMLInputElement;
        if (input.name === 'notepad-mode' && isOneOf(NOTE_MODES, input.value)) {
          void this.changeMode(input.value);
        }
        if (input.name === 'notepad-tool' && isOneOf(SKETCH_TOOLS, input.value)) {
          this.sketch?.setTool(input.value);
        }
        if (input.name === 'notepad-color' && isInkColor(input.value)) {
          this.sketch?.setColor(input.value);
        }
      },
      {signal},
    );

    // The list is built as it opens, so it shows the latest titles and times.
    notesPopover.addEventListener(
      'beforetoggle',
      (event) => {
        if (event.newState !== 'open') {
          return;
        }
        if (!this.library) {
          event.preventDefault();
          return;
        }

        this.save();
        const {noteList, noteTemplate} = this.elements;
        renderNoteList(noteList, noteTemplate, this.library.summaries(), this.library.current().id, new Date());
      },
      {signal},
    );

    win.addEventListener('keydown', (event) => this.handleShortcut(event), {signal});

    // The last chances to save before the page is closed or frozen.
    doc.addEventListener(
      'visibilitychange',
      () => {
        if (doc.visibilityState === 'hidden') {
          this.save();
        }
      },
      {signal},
    );
    win.addEventListener('pagehide', () => this.save(), {signal});
  }

  /**
   * Sketches are drawn in colours resolved for the theme, so they're redrawn when it changes: through the system
   * setting, or through the toolbox's own, which sets `<meta name="color-scheme">`.
   */
  private watchTheme(): void {
    const doc = this.root.ownerDocument;
    const win = doc.defaultView ?? window;
    const refresh = (): void => this.sketch?.refreshColors();

    if (typeof win.matchMedia === 'function') {
      win.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', refresh, {
        signal: this.controller.signal,
      });
    }

    const meta = doc.querySelector('meta[name="color-scheme"]');
    if (meta) {
      this.themeObserver = new win.MutationObserver(refresh);
      this.themeObserver.observe(meta, {attributes: true, attributeFilter: ['content']});
    }
  }

  /**
   * Ctrl or ⌘ with S exports and O imports, instead of saving or opening the page. In sketches, Z undoes, and
   * Shift+Z or Ctrl+Y redoes.
   */
  private handleShortcut(event: KeyboardEvent): void {
    if (event.defaultPrevented || event.altKey || this.dialog.isOpen() || !this.library) {
      return;
    }
    if (!(event.ctrlKey || event.metaKey)) {
      return;
    }

    const action = this.shortcutAction(event.key.toLowerCase(), event.shiftKey, event.ctrlKey);
    if (!action) {
      return;
    }

    event.preventDefault();
    this.actions[action]?.();
  }

  private shortcutAction(key: string, shift: boolean, ctrl: boolean): string | undefined {
    const isSketch = this.library?.current().mode === 'sketch';

    if (key === 's' && !shift) {
      return isSketch ? 'export-png' : 'export-text';
    }
    if (key === 'o' && !shift) {
      return 'import';
    }
    if (!isSketch) {
      return undefined;
    }
    if (key === 'z') {
      return shift ? 'redo' : 'undo';
    }
    if (key === 'y' && ctrl && !shift) {
      return 'redo';
    }
    return undefined;
  }

  /**
   * Shows the open note: the text box for text, or the sketch pad for a sketch.
   */
  private showNote(): void {
    const note = this.library?.current();
    if (!note) {
      return;
    }

    clearTimeout(this.saveTimer);
    this.hasUnsavedChanges = false;

    const {text, sketchArea, exportText, exportSketch} = this.elements;
    const isText = note.mode === 'text';
    text.hidden = !isText;
    sketchArea.hidden = isText;
    exportText.hidden = !isText;
    exportSketch.hidden = isText;
    this.root.classList.toggle('notepad--sketch', !isText);
    this.showMode(note.mode);

    if (note.mode === 'text') {
      text.value = note.text;
    } else {
      this.sketchPad().load(note.strokes);
    }
    this.updateSketchButtons();
  }

  private showMode(mode: NoteMode): void {
    for (const input of this.elements.modeInputs) {
      input.checked = input.value === mode;
    }
  }

  private focusNote(): void {
    if (this.library?.current().mode === 'text') {
      this.elements.text.focus();
    }
  }

  /**
   * The sketch pad, created the first time a sketch is shown, so text notes never need a canvas.
   */
  private sketchPad(): SketchPad {
    if (this.sketch) {
      return this.sketch;
    }

    const {surface, canvas, liveCanvas, swatches} = this.elements;
    const sketch = new SketchPad(
      {surface, input: liveCanvas, swatches},
      createCanvasRenderer(canvas, liveCanvas),
      [],
      () => {
        this.markChanged();
        this.updateSketchButtons();
      },
    );

    const checked = (name: string): string | undefined =>
      this.root.querySelector<HTMLInputElement>(`input[name="${name}"]:checked`)?.value;
    const tool = checked('notepad-tool');
    const color = checked('notepad-color');
    if (isOneOf(SKETCH_TOOLS, tool)) {
      sketch.setTool(tool);
    }
    if (isInkColor(color)) {
      sketch.setColor(color);
    }

    this.sketch = sketch;
    return sketch;
  }

  private updateSketchButtons(): void {
    const {undo, redo, clear} = this.elements;
    undo.disabled = !this.sketch?.canUndo();
    redo.disabled = !this.sketch?.canRedo();
    clear.disabled = !this.sketch || this.sketch.getStrokes().length === 0;
  }

  private async selectNote(id: string): Promise<void> {
    const library = this.library;
    if (!library) {
      return;
    }

    this.elements.notesPopover.hidePopover();
    this.save();
    try {
      await library.select(id);
    } catch {
      this.showStatus(MESSAGES.openFailed);
      return;
    }

    if (this.controller.signal.aborted) {
      return;
    }
    this.showNote();
    this.focusNote();
  }

  private createNote(mode: NoteMode, text = ''): void {
    const library = this.library;
    if (!library) {
      return;
    }

    this.elements.notesPopover.hidePopover();
    this.save();
    this.track(library.create(mode, text));
    this.showNote();
    this.focusNote();
  }

  /**
   * Switching an empty note's type just switches it. Otherwise it would lose the note's content, so it asks first,
   * and offers to start a new note of that type instead.
   */
  private async changeMode(mode: NoteMode): Promise<void> {
    const library = this.library;
    if (!library || mode === library.current().mode) {
      return;
    }

    this.save();
    const note = library.current();
    if (!isEmptyNote(note)) {
      const choice = await this.dialog.ask({
        title: `Switch to ${MODES[mode].name}?`,
        text: `This note's ${MODES[note.mode].content} will be lost. To keep it, start ${MODES[mode].name} instead.`,
        actions: [
          {value: 'cancel', label: 'Cancel'},
          {value: 'switch', label: 'Switch and discard', tone: 'danger'},
          {value: 'new', label: MODES[mode].newLabel, tone: 'primary'},
        ],
      });

      if (this.controller.signal.aborted) {
        return;
      }
      if (choice === 'new') {
        this.createNote(mode);
        return;
      }
      if (choice !== 'switch') {
        this.showMode(note.mode);
        return;
      }
    }

    this.track(library.convert(mode));
    this.showNote();
    this.focusNote();
  }

  private async deleteNote(): Promise<void> {
    const library = this.library;
    if (!library) {
      return;
    }

    this.elements.notesPopover.hidePopover();
    this.save();
    const title = noteTitle(library.current());
    const choice = await this.dialog.ask({
      title: 'Delete this note?',
      text: `“${title}” will be deleted from this device. This can't be undone.`,
      actions: [
        {value: 'cancel', label: 'Cancel'},
        {value: 'delete', label: 'Delete', tone: 'danger'},
      ],
    });
    if (choice !== 'delete' || this.controller.signal.aborted) {
      return;
    }

    let message = `Deleted ${title}`;
    try {
      await library.deleteCurrent();
    } catch {
      message = MESSAGES.deleteFailed;
    }

    if (this.controller.signal.aborted) {
      return;
    }
    this.showNote();
    this.showStatus(message);
  }

  /**
   * Prompts for a text file and opens it as a new note.
   */
  private async importFile(): Promise<void> {
    this.elements.notesPopover.hidePopover();

    let file: File | null;
    let contents: string;
    try {
      file = await this.files.open(TEXT_FILES);
      if (!file) {
        return;
      }
      contents = await file.text();
    } catch {
      this.showStatus(MESSAGES.importFailed);
      return;
    }

    if (this.controller.signal.aborted) {
      return;
    }
    this.createNote('text', contents);
    this.elements.text.setSelectionRange(0, 0);
    this.showStatus(`Imported ${file.name}`);
  }

  private async exportNote(format: ExportFormat): Promise<void> {
    const library = this.library;
    if (!library) {
      return;
    }

    this.elements.exportPopover.hidePopover();
    this.save();
    const note = library.current();
    const {extension, types} = EXPORT_FORMATS[format];
    const name = fileName(noteTitle(note), extension);

    try {
      const contents = await this.exportContents(note, format);
      if (!contents) {
        this.showStatus(MESSAGES.emptySketch);
        return;
      }
      if (await this.files.save(contents, name, types)) {
        this.showStatus(`Exported ${name}`);
      }
    } catch {
      this.showStatus(MESSAGES.exportFailed);
    }
  }

  /**
   * The file to export, or `null` for an empty sketch. Sketches export in the colours they're shown in, on the
   * sketch's background.
   */
  private async exportContents(note: Note, format: ExportFormat): Promise<Blob | null> {
    if (note.mode === 'text') {
      return new Blob([note.text], {type: 'text/plain'});
    }
    if (note.strokes.length === 0) {
      return null;
    }

    const doc = this.root.ownerDocument;
    const background = getComputedStyle(this.elements.surface).backgroundColor;
    const palette = this.sketchPad().getPalette();

    if (format === 'svg') {
      return new Blob([strokesToSvg(note.strokes, palette, background)], {type: 'image/svg+xml'});
    }
    return strokesToPng(doc, note.strokes, palette, background, doc.defaultView?.devicePixelRatio || 1);
  }

  private markChanged(): void {
    this.hasUnsavedChanges = true;
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.save(), SAVE_DELAY_MS);
  }

  /**
   * Starts writing the open note if it has changed. Doesn't wait, so it can run while the tool or page goes away.
   * The notes list sees the change at once.
   */
  private save(): void {
    clearTimeout(this.saveTimer);
    const library = this.library;
    if (!library || !this.hasUnsavedChanges) {
      return;
    }

    this.hasUnsavedChanges = false;
    const content =
      library.current().mode === 'text' ? {text: this.elements.text.value} : {strokes: this.sketch?.getStrokes() ?? []};
    this.track(library.update(content), () => {
      // Tried again on the next save.
      this.hasUnsavedChanges = true;
    });
  }

  /**
   * Reports a write's failure in the status line, and its success once an earlier one has failed.
   */
  private track(write: Promise<void>, onFailure?: () => void): void {
    write.then(
      () => {
        if (this.elements.status.textContent === MESSAGES.saveFailed) {
          this.showStatus(MESSAGES.saved);
        }
      },
      () => {
        onFailure?.();
        this.showStatus(MESSAGES.saveFailed);
      },
    );
  }

  private showStatus(message: string): void {
    this.elements.status.textContent = message;
  }
}
