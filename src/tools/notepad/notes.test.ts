import type {MemoryBackend} from '@shell/testDoubles';
import type {ToolStore} from '@shell/toolStore';
import type {Note} from './notes';

import {beforeEach, describe, expect, it, vi} from 'vite-plus/test';
import {createMemoryBackend} from '@shell/testDoubles';
import {createToolStore} from '@shell/toolStore';
import {isEmptyNote, NOTE_KEYS, NoteLibrary, noteTitle, parseNote} from './notes';

describe('noteTitle', () => {
  const textNote = (text: string): Note => ({id: 'a', mode: 'text', text, updated: 0});

  it("should use a text note's first line that isn't blank", () => {
    expect(noteTitle(textNote('\n  \n  Shopping list  \nMilk'))).toBe('Shopping list');
  });

  it('should shorten long first lines', () => {
    const title = noteTitle(textNote('x'.repeat(100)));

    expect(title).toHaveLength(60);
    expect(title.endsWith('…')).toBe(true);
  });

  it('should name empty notes and sketches', () => {
    expect(noteTitle(textNote('   '))).toBe('Untitled note');
    expect(noteTitle({id: 'b', mode: 'sketch', strokes: [], updated: 0})).toBe('Sketch');
  });
});

describe('isEmptyNote', () => {
  it('should treat whitespace as empty text, and a sketch with no strokes as empty', () => {
    expect(isEmptyNote({id: 'a', mode: 'text', text: ' \n', updated: 0})).toBe(true);
    expect(isEmptyNote({id: 'a', mode: 'text', text: 'Hi', updated: 0})).toBe(false);
    expect(isEmptyNote({id: 'b', mode: 'sketch', strokes: [], updated: 0})).toBe(true);
    expect(isEmptyNote({id: 'b', mode: 'sketch', strokes: [{color: 'ink', points: [1, 2, 3]}], updated: 0})).toBe(
      false,
    );
  });
});

describe('parseNote', () => {
  it('should reject records of the wrong shape', () => {
    expect(parseNote(null)).toBeNull();
    expect(parseNote({id: 'a', mode: 'text', updated: 0})).toBeNull();
    expect(parseNote({id: 'a', mode: 'video', text: '', updated: 0})).toBeNull();
  });

  it('should drop strokes that are malformed and keep the rest', () => {
    const note = parseNote({
      id: 'b',
      mode: 'sketch',
      updated: 1,
      strokes: [
        {color: 'ink', points: [1, 2, 3]},
        {color: 'purple', points: [1, 2, 3]},
        {color: 'red', points: [1]},
      ],
    });

    expect(note).toEqual({id: 'b', mode: 'sketch', updated: 1, strokes: [{color: 'ink', points: [1, 2, 3]}]});
  });
});

describe('NoteLibrary', () => {
  let backend: MemoryBackend;
  let store: ToolStore;
  let time: number;
  let ids: number;

  const load = (): Promise<NoteLibrary> =>
    NoteLibrary.load(store, {now: () => time++, createId: () => `note-${++ids}`});

  const stored = (key: string): unknown => backend.records.get(`notepad:${key}`);

  beforeEach(() => {
    backend = createMemoryBackend();
    store = createToolStore(backend, 'notepad');
    time = 1000;
    ids = 0;
  });

  it('should start with one empty text note on a first visit', async () => {
    const library = await load();

    expect(library.current()).toEqual({id: 'note-1', mode: 'text', text: '', updated: 1000});
    expect(library.summaries()).toEqual([{id: 'note-1', mode: 'text', title: 'Untitled note', updated: 1000}]);
    expect(stored(NOTE_KEYS.current)).toBe('note-1');
  });

  it("should move the first notepad's single note into the first note", async () => {
    backend.records.set('notepad:text', 'Old note');

    const library = await load();

    expect(library.current()).toMatchObject({mode: 'text', text: 'Old note'});
    expect(stored(NOTE_KEYS.note('note-1'))).toMatchObject({text: 'Old note'});
    expect(backend.records.has('notepad:text')).toBe(false);
  });

  it('should reopen the note that was open last time', async () => {
    const first = await load();
    await first.create('sketch');
    await first.create('text', 'Third');
    await first.select('note-2');

    const again = await load();

    expect(again.current()).toMatchObject({id: 'note-2', mode: 'sketch'});
    expect(again.summaries().map((summary) => summary.id)).toEqual(['note-3', 'note-2', 'note-1']);
  });

  it('should open the newest note when the open one is missing', async () => {
    const first = await load();
    await first.create('text', 'Newest');
    backend.records.set('notepad:current', 'gone');

    const again = await load();

    expect(again.current()).toMatchObject({id: 'note-2', text: 'Newest'});
  });

  it('should list notes most recently changed first, with titles', async () => {
    const library = await load();
    await library.create('text', 'Second');
    await library.select('note-1');
    await library.update({text: 'First, edited'});

    expect(library.summaries().map((summary) => summary.title)).toEqual(['First, edited', 'Second']);
  });

  it('should ignore content of the other mode', async () => {
    const library = await load();

    await library.update({strokes: [{color: 'ink', points: [1, 2, 3]}]});

    expect(library.current()).toMatchObject({mode: 'text', text: ''});
  });

  it('should convert a note to the other mode, keeping its id and dropping its content', async () => {
    const library = await load();
    await library.update({text: 'Gone soon'});

    await library.convert('sketch');

    expect(library.current()).toMatchObject({id: 'note-1', mode: 'sketch', strokes: []});
    expect(stored(NOTE_KEYS.note('note-1'))).toMatchObject({mode: 'sketch'});
  });

  it('should open the newest remaining note after deleting one', async () => {
    const library = await load();
    await library.create('text', 'Second');
    await library.create('text', 'Third');
    await library.select('note-2');

    await library.deleteCurrent();

    expect(library.current()).toMatchObject({id: 'note-3'});
    expect(library.summaries().map((summary) => summary.id)).toEqual(['note-3', 'note-1']);
    expect(backend.records.has(`notepad:${NOTE_KEYS.note('note-2')}`)).toBe(false);
    expect(stored(NOTE_KEYS.current)).toBe('note-3');
  });

  it('should start a new text note after deleting the last one', async () => {
    const library = await load();
    await library.convert('sketch');

    await library.deleteCurrent();

    expect(library.current()).toMatchObject({id: 'note-2', mode: 'text', text: ''});
    expect(library.summaries()).toHaveLength(1);
  });

  it('should show changes in memory at once, before they are written', async () => {
    const library = await load();

    const write = library.create('text', 'Instant');

    expect(library.current()).toMatchObject({text: 'Instant'});
    expect(library.summaries()[0]?.title).toBe('Instant');
    await write;
  });

  it('should write changes in the order they were made', async () => {
    const library = await load();
    const set = vi.spyOn(store, 'set');

    const edit = library.update({text: 'Edited'});
    const open = library.create('sketch');
    await Promise.all([edit, open]);

    const writes = set.mock.calls.map(([key]) => key);
    expect(writes).toEqual([
      NOTE_KEYS.note('note-1'),
      NOTE_KEYS.index,
      NOTE_KEYS.current,
      NOTE_KEYS.note('note-2'),
      NOTE_KEYS.index,
      NOTE_KEYS.current,
    ]);
    expect(stored(NOTE_KEYS.note('note-1'))).toMatchObject({text: 'Edited'});
    expect(stored(NOTE_KEYS.current)).toBe('note-2');
  });

  it('should keep a change in memory when writing it fails, and keep writing later changes', async () => {
    const library = await load();
    vi.spyOn(store, 'set').mockRejectedValueOnce(new Error('Quota exceeded'));

    await expect(library.update({text: 'Not kept'})).rejects.toThrow('Quota exceeded');
    expect(library.current()).toMatchObject({text: 'Not kept'});

    await library.update({text: 'Kept'});
    expect(stored(NOTE_KEYS.note('note-1'))).toMatchObject({text: 'Kept'});
  });

  it("should reject loading when the store can't be read", async () => {
    store = {...store, get: () => Promise.reject(new Error('Blocked'))};

    await expect(load()).rejects.toThrow('Blocked');
  });
});
