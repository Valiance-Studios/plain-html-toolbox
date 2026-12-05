import type {FileAccess} from '@shell/files';
import type {MemoryBackend} from '@shell/testDoubles';
import type {MountedTool, ToolContext} from '@tools/types';
import type {Note} from './notes';

import {afterEach, beforeEach, describe, expect, it, vi} from 'vite-plus/test';
import {createMemoryBackend, createUnusedFileAccess} from '@shell/testDoubles';
import {createToolStore} from '@shell/toolStore';
import {mount} from './index';
import {MESSAGES, SAVE_DELAY_MS} from './notepadUIClass';
import {SketchPad} from './sketch/sketchPad';

/**
 * A 2D context that accepts every call and draws nothing, since jsdom has no canvas.
 */
function createFakeContext(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const noop = (): void => {};
  return new Proxy({canvas} as Record<PropertyKey, unknown>, {
    get: (target, property) => (property in target ? target[property] : noop),
  }) as unknown as CanvasRenderingContext2D;
}

describe('Notepad', () => {
  let host: HTMLElement;
  let backend: MemoryBackend;
  let files: FileAccess;
  let tool: MountedTool;
  let meta: HTMLMetaElement;

  // The real notepad.html, mounted with an in-memory store in place of IndexedDB.
  const mountNotepad = async (context: Partial<ToolContext> = {}): Promise<void> => {
    tool = mount(host, {store: createToolStore(backend, 'notepad'), files, ...context});
    await vi.waitFor(() => expect(text().readOnly).toBe(false));
  };

  const query = <T extends Element>(selector: string): T => host.querySelector(selector) as T;
  const text = (): HTMLTextAreaElement => query('.notepad__text');
  const sketchArea = (): HTMLElement => query('.notepad__sketch');
  const liveCanvas = (): HTMLCanvasElement => query('.notepad__canvas--live');
  const status = (): string | null | undefined => query('.notepad__status').textContent;
  const dialog = (): HTMLDialogElement => query('.notepad__dialog');
  const dialogTitle = (): string | null => query('.notepad__dialog-title').textContent;
  const button = (action: string): HTMLButtonElement => query(`[data-action="${action}"]`);
  const modeInput = (mode: string): HTMLInputElement => query(`input[name="notepad-mode"][value="${mode}"]`);

  const storedNote = (id = backend.records.get('notepad:current')): Note | undefined =>
    backend.records.get(`notepad:note:${String(id)}`) as Note | undefined;

  const seedNotes = (...notes: Note[]): void => {
    for (const note of notes) {
      backend.records.set(`notepad:note:${note.id}`, note);
    }
    backend.records.set(
      'notepad:notes',
      notes.map((note) => ({
        id: note.id,
        mode: note.mode,
        title: note.mode === 'text' ? note.text : 'Sketch',
        updated: note.updated,
      })),
    );
    backend.records.set('notepad:current', notes[0]?.id);
  };

  const type = (value: string): void => {
    text().value = value;
    text().dispatchEvent(new Event('input', {bubbles: true}));
  };

  const chooseMode = (mode: string): void => {
    modeInput(mode).checked = true;
    modeInput(mode).dispatchEvent(new Event('change', {bubbles: true}));
  };

  const drawStroke = (): void => {
    const init = {pointerId: 1, pointerType: 'mouse', button: 0, bubbles: true, cancelable: true};
    liveCanvas().dispatchEvent(new PointerEvent('pointerdown', {...init, clientX: 10, clientY: 10}));
    liveCanvas().dispatchEvent(new PointerEvent('pointermove', {...init, clientX: 40, clientY: 30}));
    liveCanvas().dispatchEvent(new PointerEvent('pointerup', {...init, clientX: 40, clientY: 30}));
  };

  const pressShortcut = (key: string, init: KeyboardEventInit = {}): KeyboardEvent => {
    const event = new KeyboardEvent('keydown', {key, ctrlKey: true, cancelable: true, ...init});
    window.dispatchEvent(event);
    return event;
  };

  // jsdom has no popovers, so the list is opened by sending the event the browser sends before opening it.
  const openNotes = (): HTMLButtonElement[] => {
    const event = Object.assign(new Event('beforetoggle', {cancelable: true}), {newState: 'open'});
    query('#notepad-notes').dispatchEvent(event);
    return [...host.querySelectorAll<HTMLButtonElement>('.notepad__note')];
  };

  const answerDialog = async (value: string): Promise<void> => {
    await vi.waitFor(() => expect(dialog().open).toBe(true));
    dialog().close(value);
  };

  const textFile = (contents: string, name = 'todo.txt'): File => new File([contents], name, {type: 'text/plain'});

  beforeEach(() => {
    host = document.createElement('div');
    document.body.append(host);
    meta = document.createElement('meta');
    meta.name = 'color-scheme';
    meta.content = 'light dark';
    document.head.append(meta);
    backend = createMemoryBackend();
    files = createUnusedFileAccess();

    // jsdom has no modal dialogs, popovers, or canvas.
    HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
      this.open = true;
    };
    HTMLDialogElement.prototype.close = function (this: HTMLDialogElement, returnValue?: string) {
      if (returnValue !== undefined) {
        this.returnValue = returnValue;
      }
      this.open = false;
      this.dispatchEvent(new Event('close'));
    };
    HTMLElement.prototype.hidePopover = () => {};
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
      return createFakeContext(this);
    } as unknown as HTMLCanvasElement['getContext']);
    HTMLCanvasElement.prototype.toBlob = (callback) => callback(new Blob(['png'], {type: 'image/png'}));
  });

  // Stops this test's notepad from also responding to the next test's key presses.
  afterEach(() => {
    tool.destroy();
    host.remove();
    meta.remove();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  describe('Saving', () => {
    it('should open the note that was open last time', async () => {
      seedNotes({id: 'a', mode: 'text', text: 'Buy milk', updated: 1});

      await mountNotepad();

      expect(text().value).toBe('Buy milk');
      expect(text().placeholder).toBe('Start typing…');
    });

    it("should keep the first notepad's single note", async () => {
      backend.records.set('notepad:text', 'From before');

      await mountNotepad();

      expect(text().value).toBe('From before');
      expect(storedNote()).toMatchObject({mode: 'text', text: 'From before'});
    });

    it('should keep the note read-only until it has loaded', () => {
      tool = mount(host, {store: createToolStore(backend, 'notepad'), files});

      expect(text().readOnly).toBe(true);
    });

    it('should save after a pause in typing', async () => {
      await mountNotepad();
      vi.useFakeTimers();

      type('Draft');
      vi.advanceTimersByTime(SAVE_DELAY_MS - 1);
      expect(storedNote()).toMatchObject({text: ''});

      vi.advanceTimersByTime(1);
      await vi.waitFor(() => expect(storedNote()).toMatchObject({text: 'Draft'}));
    });

    it('should save at once when the tool is destroyed', async () => {
      await mountNotepad();

      type('Unsaved');
      tool.destroy();

      await vi.waitFor(() => expect(storedNote()).toMatchObject({text: 'Unsaved'}));
    });

    it('should save at once when the page is hidden', async () => {
      await mountNotepad();

      type('Leaving');
      window.dispatchEvent(new Event('pagehide'));

      await vi.waitFor(() => expect(storedNote()).toMatchObject({text: 'Leaving'}));
    });

    it("should not save over notes it couldn't read, but still work for the visit", async () => {
      const set = vi.fn<() => Promise<void>>().mockResolvedValue();
      const remove = vi.fn<() => Promise<void>>().mockResolvedValue();
      await mountNotepad({store: {get: () => Promise.reject(new Error('Blocked')), set, delete: remove}});

      type('New text');
      tool.destroy();

      expect(text().readOnly).toBe(false);
      expect(status()).toBe(MESSAGES.notKept);
      expect(set).not.toHaveBeenCalled();
      expect(remove).not.toHaveBeenCalled();
    });

    it('should say when saving fails, and recover on the next successful save', async () => {
      const store = createToolStore(backend, 'notepad');
      await mountNotepad({store});
      vi.spyOn(store, 'set').mockRejectedValueOnce(new Error('Quota exceeded'));

      type('First');
      window.dispatchEvent(new Event('pagehide'));
      await vi.waitFor(() => expect(status()).toBe(MESSAGES.saveFailed));

      type('Second');
      window.dispatchEvent(new Event('pagehide'));
      await vi.waitFor(() => expect(status()).toBe(MESSAGES.saved));
      expect(storedNote()).toMatchObject({text: 'Second'});
    });
  });

  describe('Font option', () => {
    const fontOption = () => tool.options.find((option) => option.id === 'font');

    it('should switch to a monospace font and remember it', async () => {
      await mountNotepad();

      fontOption()?.select('mono');

      expect(host.querySelector('.notepad')?.classList.contains('notepad--mono')).toBe(true);
      expect(fontOption()?.value()).toBe('mono');
      await vi.waitFor(() => expect(backend.records.get('notepad:font')).toBe('mono'));
    });

    it('should start with the remembered font', async () => {
      backend.records.set('notepad:font', 'mono');

      await mountNotepad();

      expect(fontOption()?.value()).toBe('mono');
    });

    it('should ignore an unknown stored font', async () => {
      backend.records.set('notepad:font', 'comic');

      await mountNotepad();

      expect(fontOption()?.value()).toBe('sans');
    });
  });

  describe('Notes list', () => {
    beforeEach(() => {
      seedNotes({id: 'a', mode: 'text', text: 'Older', updated: 1}, {id: 'b', mode: 'sketch', strokes: [], updated: 2});
    });

    it('should list every note, newest first, marking the open one', async () => {
      await mountNotepad();

      const notes = openNotes();

      expect(notes.map((note) => note.querySelector('.notepad__note-title')?.textContent)).toEqual(['Sketch', 'Older']);
      expect(notes[1]?.getAttribute('aria-current')).toBe('true');
      expect(notes[0]?.querySelector('[data-mode="sketch"]')).not.toBeNull();
      expect(notes[0]?.querySelector('[data-mode="text"]')).toBeNull();
    });

    it('should show the title of unsaved typing', async () => {
      await mountNotepad();
      type('Renamed by typing');

      const notes = openNotes();

      expect(notes[0]?.querySelector('.notepad__note-title')?.textContent).toBe('Renamed by typing');
    });

    it('should open a note from the list, after saving the open one', async () => {
      await mountNotepad();
      type('Edited');

      openNotes()
        .find((note) => note.dataset.noteId === 'b')
        ?.click();

      await vi.waitFor(() => expect(sketchArea().hidden).toBe(false));
      expect(text().hidden).toBe(true);
      expect(modeInput('sketch').checked).toBe(true);
      expect(storedNote('a')).toMatchObject({text: 'Edited'});
      expect(backend.records.get('notepad:current')).toBe('b');
    });

    it('should start a new text note, keeping the open one', async () => {
      await mountNotepad();

      button('new-text').click();

      expect(text().value).toBe('');
      expect(openNotes()).toHaveLength(3);
    });

    it('should start a new sketch', async () => {
      await mountNotepad();

      button('new-sketch').click();

      expect(sketchArea().hidden).toBe(false);
      await vi.waitFor(() => expect(storedNote()).toMatchObject({mode: 'sketch', strokes: []}));
    });

    it('should keep the note if deleting it is cancelled', async () => {
      await mountNotepad();

      button('delete').click();
      await answerDialog('cancel');

      expect(text().value).toBe('Older');
      expect(storedNote('a')).toBeDefined();
    });

    it('should delete the note once confirmed, and open the next newest', async () => {
      await mountNotepad();

      button('delete').click();
      await vi.waitFor(() => expect(dialogTitle()).toBe('Delete this note?'));
      await answerDialog('delete');

      await vi.waitFor(() => expect(status()).toBe('Deleted Older'));
      expect(sketchArea().hidden).toBe(false);
      expect(storedNote('a')).toBeUndefined();
    });
  });

  describe('Switching type', () => {
    it('should switch an empty note without asking', async () => {
      await mountNotepad();

      chooseMode('sketch');

      expect(dialog().open).toBe(false);
      expect(sketchArea().hidden).toBe(false);
      await vi.waitFor(() => expect(storedNote()).toMatchObject({mode: 'sketch'}));
    });

    it('should stop text selection while sketching, and allow it again for text', async () => {
      await mountNotepad();
      const notepad = query('.notepad');
      expect(notepad.classList.contains('notepad--sketch')).toBe(false);

      chooseMode('sketch');
      expect(notepad.classList.contains('notepad--sketch')).toBe(true);

      chooseMode('text');
      expect(notepad.classList.contains('notepad--sketch')).toBe(false);
    });

    it('should ask before discarding text, and keep it if cancelled', async () => {
      await mountNotepad();
      type('Keep me');

      chooseMode('sketch');
      await vi.waitFor(() => expect(dialogTitle()).toBe('Switch to a sketch?'));
      await answerDialog('cancel');

      await vi.waitFor(() => expect(modeInput('text').checked).toBe(true));
      expect(text().value).toBe('Keep me');
      expect(text().hidden).toBe(false);
    });

    it('should discard the text once confirmed', async () => {
      await mountNotepad();
      type('Discard me');

      chooseMode('sketch');
      await answerDialog('switch');

      await vi.waitFor(() => expect(storedNote()).toMatchObject({mode: 'sketch', strokes: []}));
      expect(sketchArea().hidden).toBe(false);
    });

    it('should start a new sketch instead, keeping the text note', async () => {
      await mountNotepad();
      type('Still here');
      const original = backend.records.get('notepad:current');

      chooseMode('sketch');
      await answerDialog('new');

      await vi.waitFor(() => expect(storedNote()).toMatchObject({mode: 'sketch'}));
      expect(storedNote(original)).toMatchObject({mode: 'text', text: 'Still here'});
    });

    it('should ask before discarding a drawing', async () => {
      await mountNotepad();
      chooseMode('sketch');
      drawStroke();

      chooseMode('text');

      await vi.waitFor(() => expect(dialogTitle()).toBe('Switch to a text note?'));
      await answerDialog('cancel');
    });
  });

  describe('Sketching', () => {
    beforeEach(async () => {
      seedNotes({id: 's', mode: 'sketch', strokes: [], updated: 1});
      await mountNotepad();
    });

    it('should save strokes after a pause in drawing', async () => {
      drawStroke();

      await vi.waitFor(() => expect(storedNote('s')).toMatchObject({strokes: [{color: 'ink'}]}));
    });

    it('should draw in the chosen colour', async () => {
      const red = query<HTMLInputElement>('input[name="notepad-color"][value="red"]');
      red.checked = true;
      red.dispatchEvent(new Event('change', {bubbles: true}));

      drawStroke();
      window.dispatchEvent(new Event('pagehide'));

      await vi.waitFor(() => expect(storedNote('s')).toMatchObject({strokes: [{color: 'red'}]}));
    });

    it('should undo with Ctrl+Z and redo with Ctrl+Shift+Z or Ctrl+Y', () => {
      expect(button('undo').disabled).toBe(true);
      drawStroke();
      expect(button('undo').disabled).toBe(false);

      expect(pressShortcut('z').defaultPrevented).toBe(true);
      expect(button('undo').disabled).toBe(true);
      expect(button('redo').disabled).toBe(false);

      pressShortcut('Z', {shiftKey: true});
      expect(button('redo').disabled).toBe(true);

      pressShortcut('z');
      pressShortcut('y');
      expect(button('clear').disabled).toBe(false);
    });

    it('should clear with the Clear button, as an undoable step', () => {
      drawStroke();

      button('clear').click();
      expect(button('clear').disabled).toBe(true);

      button('undo').click();
      expect(button('clear').disabled).toBe(false);
    });

    it('should ignore shortcuts while a dialog is open', async () => {
      drawStroke();
      chooseMode('text');
      await vi.waitFor(() => expect(dialog().open).toBe(true));

      expect(pressShortcut('z').defaultPrevented).toBe(false);
      expect(button('undo').disabled).toBe(false);
      dialog().close('cancel');
    });

    it('should redraw in new colours when the theme changes', async () => {
      const refresh = vi.spyOn(SketchPad.prototype, 'refreshColors');

      meta.content = 'dark';

      await vi.waitFor(() => expect(refresh).toHaveBeenCalled());
    });
  });

  describe('Import', () => {
    it('should open an imported file as a new note, keeping the open one', async () => {
      seedNotes({id: 'a', mode: 'text', text: 'Keep me', updated: 1});
      files = {...createUnusedFileAccess(), open: () => Promise.resolve(textFile('From a file'))};
      await mountNotepad();

      button('import').click();

      await vi.waitFor(() => expect(text().value).toBe('From a file'));
      expect(status()).toBe('Imported todo.txt');
      expect(storedNote('a')).toMatchObject({text: 'Keep me'});
      await vi.waitFor(() => expect(storedNote()).toMatchObject({text: 'From a file'}));
    });

    it('should leave the notes alone when the picker is dismissed', async () => {
      seedNotes({id: 'a', mode: 'text', text: 'Same', updated: 1});
      const open = vi.fn<FileAccess['open']>().mockResolvedValue(null);
      files = {...createUnusedFileAccess(), open};
      await mountNotepad();

      button('import').click();
      await vi.waitFor(() => expect(open).toHaveBeenCalled());

      expect(text().value).toBe('Same');
      expect(openNotes()).toHaveLength(1);
      expect(status()).toBe(MESSAGES.saved);
    });

    it('should import with Ctrl+O instead of opening a page', async () => {
      const open = vi.fn<FileAccess['open']>().mockResolvedValue(null);
      files = {...createUnusedFileAccess(), open};
      await mountNotepad();

      const event = pressShortcut('o');

      expect(event.defaultPrevented).toBe(true);
      expect(open).toHaveBeenCalled();
    });
  });

  describe('Export', () => {
    it('should export a text note as a text file named after it', async () => {
      const save = vi.fn<FileAccess['save']>().mockResolvedValue(true);
      files = {...createUnusedFileAccess(), save};
      await mountNotepad();
      type('Shopping: list\nMilk');

      button('export-text').click();

      await vi.waitFor(() => expect(status()).toBe('Exported Shopping list.txt'));
      const [contents, name] = save.mock.calls[0] ?? [];
      expect(await contents?.text()).toBe('Shopping: list\nMilk');
      expect(name).toBe('Shopping list.txt');
    });

    it('should export with Ctrl+S instead of saving the page', async () => {
      const save = vi.fn<FileAccess['save']>().mockResolvedValue(false);
      files = {...createUnusedFileAccess(), save};
      await mountNotepad();

      const event = pressShortcut('s');

      expect(event.defaultPrevented).toBe(true);
      await vi.waitFor(() => expect(save).toHaveBeenCalled());
    });

    it('should say when exporting fails', async () => {
      files = {...createUnusedFileAccess(), save: () => Promise.reject(new Error('Disk full'))};
      await mountNotepad();

      button('export-text').click();

      await vi.waitFor(() => expect(status()).toBe(MESSAGES.exportFailed));
    });

    it('should export a sketch as a PNG with Ctrl+S', async () => {
      const save = vi.fn<FileAccess['save']>().mockResolvedValue(true);
      files = {...createUnusedFileAccess(), save};
      seedNotes({id: 's', mode: 'sketch', strokes: [{color: 'ink', points: [1, 1, 3]}], updated: 1});
      await mountNotepad();

      pressShortcut('s');

      await vi.waitFor(() => expect(status()).toBe('Exported Sketch.png'));
      expect(save.mock.calls[0]?.[0].type).toBe('image/png');
    });

    it('should export a sketch as an SVG', async () => {
      const save = vi.fn<FileAccess['save']>().mockResolvedValue(true);
      files = {...createUnusedFileAccess(), save};
      seedNotes({id: 's', mode: 'sketch', strokes: [{color: 'ink', points: [1, 1, 3]}], updated: 1});
      await mountNotepad();

      button('export-svg').click();

      await vi.waitFor(() => expect(status()).toBe('Exported Sketch.svg'));
      expect(await save.mock.calls[0]?.[0].text()).toContain('<svg');
    });

    it('should say there is nothing to export from an empty sketch', async () => {
      const save = vi.fn<FileAccess['save']>();
      files = {...createUnusedFileAccess(), save};
      seedNotes({id: 's', mode: 'sketch', strokes: [], updated: 1});
      await mountNotepad();

      button('export-png').click();

      await vi.waitFor(() => expect(status()).toBe(MESSAGES.emptySketch));
      expect(save).not.toHaveBeenCalled();
    });

    it('should stop responding to shortcuts once destroyed', async () => {
      const save = vi.fn<FileAccess['save']>().mockResolvedValue(true);
      files = {...createUnusedFileAccess(), save};
      await mountNotepad();

      tool.destroy();
      const event = pressShortcut('s');

      expect(event.defaultPrevented).toBe(false);
      expect(save).not.toHaveBeenCalled();
    });
  });
});
