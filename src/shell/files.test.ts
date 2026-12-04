import {afterEach, describe, expect, it, vi} from 'vite-plus/test';
import {createFileAccess} from './files';

const TEXT = [{description: 'Text files', accept: {'text/plain': ['.txt', '.md']}}];

describe('createFileAccess', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  describe('without file pickers', () => {
    it('should open a file through a file input that accepts the given types', async () => {
      const file = new File(['Hello'], 'hello.txt');
      vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(function (this: HTMLInputElement) {
        expect(this.accept).toBe('text/plain,.txt,.md');
        Object.defineProperty(this, 'files', {value: [file]});
        this.dispatchEvent(new Event('change'));
      });

      expect(await createFileAccess().open(TEXT)).toBe(file);
    });

    it('should resolve null when the file input is cancelled', async () => {
      vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(function (this: HTMLInputElement) {
        this.dispatchEvent(new Event('cancel'));
      });

      expect(await createFileAccess().open(TEXT)).toBeNull();
    });

    it('should save by downloading the file under its suggested name', async () => {
      vi.stubGlobal('URL', Object.assign(URL, {createObjectURL: () => 'blob:notes', revokeObjectURL: () => {}}));
      const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
        this: HTMLAnchorElement,
      ) {
        expect(this.download).toBe('notes.txt');
        expect(this.href).toBe('blob:notes');
      });

      expect(await createFileAccess().save(new Blob(['Hi']), 'notes.txt', TEXT)).toBe(true);
      expect(click).toHaveBeenCalled();
    });
  });

  describe('with file pickers', () => {
    const withPickers = (pickers: object): Window => Object.assign(Object.create(window) as Window, pickers);
    const dismissed = (): Promise<never> => Promise.reject(new DOMException('Dismissed', 'AbortError'));

    it('should write the file where the user picks', async () => {
      const writable = {write: vi.fn<(data: Blob) => Promise<void>>(), close: vi.fn<() => Promise<void>>()};
      const showSaveFilePicker = vi.fn<(options: object) => Promise<object>>(() =>
        Promise.resolve({createWritable: () => Promise.resolve(writable)}),
      );
      const files = createFileAccess(withPickers({showOpenFilePicker: dismissed, showSaveFilePicker}));
      const contents = new Blob(['Hi']);

      expect(await files.save(contents, 'notes.txt', TEXT)).toBe(true);
      expect(showSaveFilePicker).toHaveBeenCalledWith({suggestedName: 'notes.txt', types: TEXT});
      expect(writable.write).toHaveBeenCalledWith(contents);
      expect(writable.close).toHaveBeenCalled();
    });

    it('should open the file the user picks', async () => {
      const file = new File(['Hello'], 'hello.txt');
      const showOpenFilePicker = () => Promise.resolve([{getFile: () => Promise.resolve(file)}]);
      const files = createFileAccess(withPickers({showOpenFilePicker, showSaveFilePicker: dismissed}));

      expect(await files.open(TEXT)).toBe(file);
    });

    it('should resolve without a file when a picker is dismissed', async () => {
      const files = createFileAccess(withPickers({showOpenFilePicker: dismissed, showSaveFilePicker: dismissed}));

      expect(await files.open(TEXT)).toBeNull();
      expect(await files.save(new Blob(['Hi']), 'notes.txt', TEXT)).toBe(false);
    });

    it('should reject when the file cannot be written', async () => {
      const showSaveFilePicker = () => Promise.reject(new DOMException('Denied', 'NotAllowedError'));
      const files = createFileAccess(withPickers({showOpenFilePicker: dismissed, showSaveFilePicker}));

      await expect(files.save(new Blob(['Hi']), 'notes.txt', TEXT)).rejects.toThrow('Denied');
    });
  });
});
