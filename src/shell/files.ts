/**
 * Opening and saving files the user picks. Where the File System Access API exists (Chrome and Edge), its pickers
 * let people choose where a file goes. Elsewhere a file input opens and a download link saves.
 */
export interface FileType {
  readonly description: string;

  /**
   * MIME types and the extensions that go with each, such as `{'text/plain': ['.txt']}`.
   */
  readonly accept: Readonly<Record<string, readonly string[]>>;
}

export interface FileAccess {
  /**
   * The file picked, or `null` if the picker was dismissed.
   */
  open(types: readonly FileType[]): Promise<File | null>;

  /**
   * Resolves `true` once saved, or `false` if the picker was dismissed. Without the picker, a download starts and
   * it resolves `true`, since the browser doesn't say where the file went.
   */
  save(contents: Blob, suggestedName: string, types: readonly FileType[]): Promise<boolean>;
}

// Not in TypeScript's DOM types yet, since only Chromium browsers have them.
interface FilePickers {
  showOpenFilePicker(options: {types: readonly FileType[]; multiple: false}): Promise<FileSystemFileHandle[]>;
  showSaveFilePicker(options: {suggestedName: string; types: readonly FileType[]}): Promise<FileSystemFileHandle>;
}

function hasFilePickers(win: Window): win is Window & FilePickers {
  return 'showOpenFilePicker' in win && 'showSaveFilePicker' in win;
}

function isDismissal(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError';
}

/**
 * Pickers resolve `null` when dismissed, and reject for anything else, such as a file that can't be written.
 */
async function unlessDismissed<T>(pick: () => Promise<T>): Promise<T | null> {
  try {
    return await pick();
  } catch (error) {
    if (isDismissal(error)) {
      return null;
    }
    throw error;
  }
}

function openWithInput(doc: Document, types: readonly FileType[]): Promise<File | null> {
  const input = doc.createElement('input');
  input.type = 'file';
  input.accept = types.flatMap((type) => Object.entries(type.accept).flat(2)).join(',');

  return new Promise((resolve) => {
    input.addEventListener('change', () => resolve(input.files?.[0] ?? null), {once: true});
    input.addEventListener('cancel', () => resolve(null), {once: true});
    input.click();
  });
}

function saveWithDownload(doc: Document, contents: Blob, suggestedName: string): void {
  const url = URL.createObjectURL(contents);
  const link = doc.createElement('a');
  link.href = url;
  link.download = suggestedName;
  link.click();

  // The download has its own copy once it starts, but revoking straight away can cancel it in some browsers.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export function createFileAccess(win: Window = window): FileAccess {
  if (hasFilePickers(win)) {
    return {
      async open(types) {
        const handles = await unlessDismissed(() => win.showOpenFilePicker({types, multiple: false}));
        return handles?.[0]?.getFile() ?? null;
      },
      async save(contents, suggestedName, types) {
        const handle = await unlessDismissed(() => win.showSaveFilePicker({suggestedName, types}));
        if (!handle) {
          return false;
        }

        const writable = await handle.createWritable();
        await writable.write(contents);
        await writable.close();
        return true;
      },
    };
  }

  return {
    open: (types) => openWithInput(win.document, types),
    save: async (contents, suggestedName) => {
      saveWithDownload(win.document, contents, suggestedName);
      return true;
    },
  };
}
