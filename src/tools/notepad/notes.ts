import type {ToolStore} from '@shell/toolStore';
import type {Stroke} from './sketch/strokes';

import {isStroke} from './sketch/strokes';

/**
 * The notepad's notes, and where they're kept. A note is text or a sketch. Nothing here touches the DOM.
 */

export const NOTE_MODES = ['text', 'sketch'] as const;
export type NoteMode = (typeof NOTE_MODES)[number];

export interface TextNote {
  readonly id: string;
  readonly mode: 'text';
  readonly text: string;
  readonly updated: number;
}

export interface SketchNote {
  readonly id: string;
  readonly mode: 'sketch';
  readonly strokes: readonly Stroke[];
  readonly updated: number;
}

export type Note = TextNote | SketchNote;

/**
 * What the notes list shows, kept in one record so the list loads without reading every note.
 */
export interface NoteSummary {
  readonly id: string;
  readonly mode: NoteMode;
  readonly title: string;
  readonly updated: number;
}

/**
 * Records in the notepad's store. Each note is its own record, `note:<id>`.
 */
export const NOTE_KEYS = {
  index: 'notes',
  current: 'current',
  note: (id: string) => `note:${id}`,

  /**
   * The single note the first version of the notepad kept. It becomes the first note.
   */
  legacyText: 'text',
} as const;

const TITLE_LENGTH = 60;

export function noteTitle(note: Note): string {
  if (note.mode === 'sketch') {
    return 'Sketch';
  }

  const firstLine = note.text
    .split('\n')
    .map((line) => line.trim())
    .find((line) => line !== '');
  if (!firstLine) {
    return 'Untitled note';
  }

  return firstLine.length > TITLE_LENGTH ? `${firstLine.slice(0, TITLE_LENGTH - 1)}…` : firstLine;
}

export function isEmptyNote(note: Note): boolean {
  return note.mode === 'text' ? note.text.trim() === '' : note.strokes.length === 0;
}

export function emptyNote(id: string, mode: NoteMode, updated: number): Note {
  return mode === 'text' ? {id, mode, text: '', updated} : {id, mode, strokes: [], updated};
}

export function summarize(note: Note): NoteSummary {
  return {id: note.id, mode: note.mode, title: noteTitle(note), updated: note.updated};
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/**
 * Stored values come from older versions, or another tab, so their shape is checked rather than assumed.
 */
export function parseNote(value: unknown): Note | null {
  if (!isRecord(value) || typeof value.id !== 'string' || typeof value.updated !== 'number') {
    return null;
  }

  if (value.mode === 'text' && typeof value.text === 'string') {
    return {id: value.id, mode: 'text', text: value.text, updated: value.updated};
  }
  if (value.mode === 'sketch' && Array.isArray(value.strokes)) {
    return {id: value.id, mode: 'sketch', strokes: value.strokes.filter(isStroke), updated: value.updated};
  }
  return null;
}

function parseIndex(value: unknown): NoteSummary[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return value.filter(
    (entry): entry is NoteSummary =>
      isRecord(entry) &&
      typeof entry.id === 'string' &&
      (entry.mode === 'text' || entry.mode === 'sketch') &&
      typeof entry.title === 'string' &&
      typeof entry.updated === 'number',
  );
}

export interface NoteLibraryOptions {
  now?: () => number;
  createId?: () => string;
}

/**
 * Every note, and which one is open. There's always at least one, so the notepad always has a note to show.
 *
 * Changes apply in memory at once, so the notes list is current as soon as a method is called, and are written to
 * the store one after another, in the order they were made, so a slow write can't land after a later one. Methods
 * reject if the store fails, after updating what's in memory, so the notepad keeps working for this visit and can say
 * its notes aren't being kept.
 */
export class NoteLibrary {
  private store: ToolStore;
  private now: () => number;
  private createId: () => string;
  private index: NoteSummary[];
  private open: Note;
  private writes: Promise<void> = Promise.resolve();

  private constructor(store: ToolStore, index: NoteSummary[], open: Note, options: Required<NoteLibraryOptions>) {
    this.store = store;
    this.index = index;
    this.open = open;
    this.now = options.now;
    this.createId = options.createId;
  }

  /**
   * Loads the notes list and the open note. Rejects if the store can't be read, so nothing overwrites notes that
   * couldn't be loaded.
   */
  static async load(store: ToolStore, options: NoteLibraryOptions = {}): Promise<NoteLibrary> {
    const settings: Required<NoteLibraryOptions> = {
      now: options.now ?? Date.now,
      createId: options.createId ?? (() => crypto.randomUUID()),
    };

    const [storedIndex, currentId] = await Promise.all([store.get(NOTE_KEYS.index), store.get(NOTE_KEYS.current)]);
    const index = parseIndex(storedIndex);

    const preferred = index.find((summary) => summary.id === currentId) ?? newest(index);
    const open = preferred ? parseNote(await store.get(NOTE_KEYS.note(preferred.id))) : null;
    if (open) {
      return new NoteLibrary(store, index, open, settings);
    }

    // A first visit, or a list that points at a missing note: start a note, from the old single note if there is one.
    const legacy = await store.get(NOTE_KEYS.legacyText);
    const note: Note = {
      id: settings.createId(),
      mode: 'text',
      text: typeof legacy === 'string' ? legacy : '',
      updated: settings.now(),
    };
    const library = new NoteLibrary(
      store,
      index.filter((summary) => summary.id !== preferred?.id),
      note,
      settings,
    );
    await library.save(note);
    if (typeof legacy === 'string') {
      await store.delete(NOTE_KEYS.legacyText);
    }
    return library;
  }

  /**
   * Every note, most recently changed first.
   */
  summaries(): readonly NoteSummary[] {
    return this.index.toSorted((a, b) => b.updated - a.updated);
  }

  current(): Note {
    return this.open;
  }

  /**
   * Stores the open note's new content, and updates its title and time in the list. Content of the other mode is
   * ignored.
   */
  update(content: {text: string} | {strokes: readonly Stroke[]}): Promise<void> {
    const updated = this.now();
    if (this.open.mode === 'text' && 'text' in content) {
      return this.save({...this.open, text: content.text, updated});
    }
    if (this.open.mode === 'sketch' && 'strokes' in content) {
      return this.save({...this.open, strokes: content.strokes, updated});
    }
    return Promise.resolve();
  }

  /**
   * Opens another note. It's read from the store, so it opens once the promise resolves.
   */
  select(id: string): Promise<void> {
    return this.enqueue(async () => {
      if (id === this.open.id) {
        return;
      }

      const note = parseNote(await this.store.get(NOTE_KEYS.note(id)));
      if (!note) {
        throw new Error(`Note ${id} couldn't be read.`);
      }

      this.open = note;
      await this.store.set(NOTE_KEYS.current, id);
    });
  }

  /**
   * Starts a note and opens it.
   */
  create(mode: NoteMode, text = ''): Promise<void> {
    const note = emptyNote(this.createId(), mode, this.now());
    return this.save(note.mode === 'text' ? {...note, text} : note);
  }

  /**
   * Turns the open note into an empty note of the other mode, discarding its content.
   */
  convert(mode: NoteMode): Promise<void> {
    if (mode === this.open.mode) {
      return Promise.resolve();
    }
    return this.save(emptyNote(this.open.id, mode, this.now()));
  }

  /**
   * Deletes the open note, then opens the most recent one left, or starts a text note if none is. The next note is
   * read from the store, so it opens once the promise resolves.
   */
  deleteCurrent(): Promise<void> {
    return this.enqueue(async () => {
      const {id} = this.open;
      this.index = this.index.filter((summary) => summary.id !== id);

      const next = newest(this.index);
      const note = next ? parseNote(await this.store.get(NOTE_KEYS.note(next.id))) : null;
      if (note) {
        this.open = note;
        await this.store.set(NOTE_KEYS.current, note.id);
        await this.store.set(NOTE_KEYS.index, this.index);
      } else {
        const empty = emptyNote(this.createId(), 'text', this.now());
        await this.write(empty, this.apply(empty));
      }

      await this.store.delete(NOTE_KEYS.note(id));
    });
  }

  /**
   * Opens the note and puts it in the list at once, and writes it after any earlier writes.
   */
  private save(note: Note): Promise<void> {
    const index = this.apply(note);
    return this.enqueue(() => this.write(note, index));
  }

  private apply(note: Note): readonly NoteSummary[] {
    this.open = note;
    this.index = [...this.index.filter((summary) => summary.id !== note.id), summarize(note)];
    return this.index;
  }

  private async write(note: Note, index: readonly NoteSummary[]): Promise<void> {
    await this.store.set(NOTE_KEYS.note(note.id), note);
    await this.store.set(NOTE_KEYS.index, index);
    await this.store.set(NOTE_KEYS.current, note.id);
  }

  private enqueue(task: () => Promise<void>): Promise<void> {
    const result = this.writes.then(task);
    // A failed write doesn't stop later ones.
    this.writes = result.catch(() => {});
    return result;
  }
}

function newest(index: readonly NoteSummary[]): NoteSummary | undefined {
  return index.reduce<NoteSummary | undefined>(
    (latest, summary) => (!latest || summary.updated > latest.updated ? summary : latest),
    undefined,
  );
}
