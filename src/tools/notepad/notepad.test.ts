import type {MemoryBackend} from '@shell/testDoubles';
import type {FileAccess} from '@shell/files';
import type {MountedTool, ToolContext} from '@tools/types';

import {afterEach, beforeEach, describe, expect, it, vi} from 'vite-plus/test';
import {createMemoryBackend, createUnusedFileAccess} from '@shell/testDoubles';
import {createToolStore} from '@shell/toolStore';
import {mount} from './index';
import {SAVE_DELAY_MS} from './notepadUIClass';

describe('Notepad', () => {
  let host: HTMLElement;
  let backend: MemoryBackend;
  let files: FileAccess;
  let tool: MountedTool;

  // The real notepad.html, mounted with an in-memory store in place of IndexedDB.
  const mountNotepad = async (context: Partial<ToolContext> = {}): Promise<void> => {
    tool = mount(host, {store: createToolStore(backend, 'notepad'), files, ...context});
    await vi.waitFor(() => expect(text().readOnly).toBe(false));
  };

  const text = (): HTMLTextAreaElement => host.querySelector('.notepad__text') as HTMLTextAreaElement;
  const status = (): string | null | undefined => host.querySelector('.notepad__status')?.textContent;
  const dialog = (): HTMLDialogElement => host.querySelector('.notepad__dialog') as HTMLDialogElement;
  const button = (action: string): HTMLButtonElement =>
    host.querySelector(`[data-action="${action}"]`) as HTMLButtonElement;

  const type = (value: string): void => {
    text().value = value;
    text().dispatchEvent(new Event('input', {bubbles: true}));
  };

  const pressShortcut = (key: string): KeyboardEvent => {
    const event = new KeyboardEvent('keydown', {key, ctrlKey: true, cancelable: true});
    window.dispatchEvent(event);
    return event;
  };

  const textFile = (contents: string, name = 'todo.txt'): File => new File([contents], name, {type: 'text/plain'});

  beforeEach(() => {
    host = document.createElement('div');
    document.body.append(host);
    backend = createMemoryBackend();
    files = createUnusedFileAccess();

    // jsdom has no modal dialogs.
    HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
      this.open = true;
    };
    HTMLDialogElement.prototype.close = function (this: HTMLDialogElement, returnValue?: string) {
      if (returnValue !== undefined) this.returnValue = returnValue;
      this.open = false;
      this.dispatchEvent(new Event('close'));
    };
  });

  // Stops this test's notepad from also responding to the next test's key presses.
  afterEach(() => {
    tool.destroy();
    host.remove();
    vi.useRealTimers();
  });

  describe('Saving', () => {
    it('should show the saved note once it has loaded', async () => {
      backend.records.set('notepad:text', 'Buy milk');

      await mountNotepad();

      expect(text().value).toBe('Buy milk');
      expect(text().placeholder).toBe('Start typing…');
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
      expect(backend.records.has('notepad:text')).toBe(false);

      vi.advanceTimersByTime(1);
      await vi.waitFor(() => expect(backend.records.get('notepad:text')).toBe('Draft'));
    });

    it('should save at once when the tool is destroyed', async () => {
      await mountNotepad();

      type('Unsaved');
      tool.destroy();

      await vi.waitFor(() => expect(backend.records.get('notepad:text')).toBe('Unsaved'));
    });

    it('should save at once when the page is hidden', async () => {
      await mountNotepad();

      type('Leaving');
      window.dispatchEvent(new Event('pagehide'));

      await vi.waitFor(() => expect(backend.records.get('notepad:text')).toBe('Leaving'));
    });

    it("should not save over a note it couldn't read", async () => {
      const set = vi.fn<() => Promise<void>>().mockResolvedValue();
      await mountNotepad({store: {get: () => Promise.reject(new Error('Blocked')), set}});

      type('New text');
      tool.destroy();

      expect(text().readOnly).toBe(false);
      expect(status()).toContain("Can't save on this device");
      expect(set).not.toHaveBeenCalled();
    });

    it('should say when saving fails, and recover on the next successful save', async () => {
      const store = createToolStore(backend, 'notepad');
      const set = vi.spyOn(store, 'set').mockRejectedValueOnce(new Error('Quota exceeded'));
      await mountNotepad({store});

      type('First');
      window.dispatchEvent(new Event('pagehide'));
      await vi.waitFor(() => expect(status()).toContain("Couldn't save"));

      type('Second');
      window.dispatchEvent(new Event('pagehide'));
      await vi.waitFor(() => expect(status()).toBe('Saved on this device'));
      expect(set).toHaveBeenCalledTimes(2);
      expect(backend.records.get('notepad:text')).toBe('Second');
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

  describe('Import', () => {
    it('should put an imported file into an empty notepad and save it', async () => {
      files = {...createUnusedFileAccess(), open: () => Promise.resolve(textFile('From a file'))};
      await mountNotepad();

      button('import').click();

      await vi.waitFor(() => expect(text().value).toBe('From a file'));
      expect(status()).toBe('Imported todo.txt');
      await vi.waitFor(() => expect(backend.records.get('notepad:text')).toBe('From a file'));
    });

    it('should ask before replacing a note, and keep it if cancelled', async () => {
      backend.records.set('notepad:text', 'Keep me');
      files = {...createUnusedFileAccess(), open: () => Promise.resolve(textFile('Replacement'))};
      await mountNotepad();

      button('import').click();
      await vi.waitFor(() => expect(dialog().open).toBe(true));
      expect(dialog().querySelector('.notepad__file-name')?.textContent).toBe('todo.txt');

      dialog().close('cancel');
      await Promise.resolve();

      expect(text().value).toBe('Keep me');
    });

    it('should replace the note once confirmed', async () => {
      backend.records.set('notepad:text', 'Old');
      files = {...createUnusedFileAccess(), open: () => Promise.resolve(textFile('New'))};
      await mountNotepad();

      button('import').click();
      await vi.waitFor(() => expect(dialog().open).toBe(true));
      dialog().close('replace');

      await vi.waitFor(() => expect(text().value).toBe('New'));
    });

    it('should leave the note alone when the picker is dismissed', async () => {
      backend.records.set('notepad:text', 'Same');
      const open = vi.fn<FileAccess['open']>().mockResolvedValue(null);
      files = {...createUnusedFileAccess(), open};
      await mountNotepad();

      button('import').click();
      await vi.waitFor(() => expect(open).toHaveBeenCalled());

      expect(text().value).toBe('Same');
      expect(status()).toBe('Saved on this device');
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
    it('should export the note as a text file', async () => {
      const save = vi.fn<FileAccess['save']>().mockResolvedValue(true);
      files = {...createUnusedFileAccess(), save};
      await mountNotepad();
      type('Export me');

      button('export').click();

      await vi.waitFor(() => expect(status()).toBe('Exported notes.txt'));
      const [contents, name] = save.mock.calls[0] ?? [];
      expect(await contents?.text()).toBe('Export me');
      expect(name).toBe('notes.txt');
    });

    it('should export with Ctrl+S instead of saving the page', async () => {
      const save = vi.fn<FileAccess['save']>().mockResolvedValue(false);
      files = {...createUnusedFileAccess(), save};
      await mountNotepad();

      const event = pressShortcut('s');

      expect(event.defaultPrevented).toBe(true);
      expect(save).toHaveBeenCalled();
    });

    it('should say when exporting fails', async () => {
      files = {...createUnusedFileAccess(), save: () => Promise.reject(new Error('Disk full'))};
      await mountNotepad();

      button('export').click();

      await vi.waitFor(() => expect(status()).toBe("Couldn't export the note."));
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
