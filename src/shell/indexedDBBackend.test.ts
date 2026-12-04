import {IDBFactory} from 'fake-indexeddb';
import {beforeEach, describe, expect, it} from 'vite-plus/test';
import {createIndexedDBBackend} from './indexedDBBackend';

describe('createIndexedDBBackend', () => {
  // A fresh, empty IndexedDB for each test.
  let factory: IDBFactory;

  beforeEach(() => {
    factory = new IDBFactory();
  });

  it('should read back what it wrote', async () => {
    const backend = createIndexedDBBackend(() => factory);

    await backend.set('notepad', 'text', 'Buy milk');

    expect(await backend.get('notepad', 'text')).toBe('Buy milk');
  });

  it('should give undefined for a record that was never written', async () => {
    expect(await createIndexedDBBackend(() => factory).get('notepad', 'text')).toBeUndefined();
  });

  it('should keep scopes apart', async () => {
    const backend = createIndexedDBBackend(() => factory);

    await backend.set('notepad', 'text', 'Notes');
    await backend.set('doodlepad', 'text', 'Sketch');

    expect(await backend.get('notepad', 'text')).toBe('Notes');
    expect(await backend.get('doodlepad', 'text')).toBe('Sketch');
  });

  it('should overwrite a record', async () => {
    const backend = createIndexedDBBackend(() => factory);

    await backend.set('notepad', 'text', 'First');
    await backend.set('notepad', 'text', 'Second');

    expect(await backend.get('notepad', 'text')).toBe('Second');
  });

  it('should delete a record, and ignore one that was never written', async () => {
    const backend = createIndexedDBBackend(() => factory);
    await backend.set('notepad', 'text', 'Gone soon');

    await backend.delete('notepad', 'text');
    await backend.delete('notepad', 'missing');

    expect(await backend.get('notepad', 'text')).toBeUndefined();
  });

  it('should store structured values, not just strings', async () => {
    const backend = createIndexedDBBackend(() => factory);
    const value = {strokes: [{x: 1, y: 2}], updated: new Date(0)};

    await backend.set('doodlepad', 'drawing', value);

    expect(await backend.get('doodlepad', 'drawing')).toEqual(value);
  });

  it('should keep records for the next visit', async () => {
    await createIndexedDBBackend(() => factory).set('notepad', 'text', 'Still here');

    // A new backend over the same database, as after a reload.
    expect(await createIndexedDBBackend(() => factory).get('notepad', 'text')).toBe('Still here');
  });

  it('should reject when IndexedDB is unavailable, and try again on the next use', async () => {
    let blocked = true;
    const backend = createIndexedDBBackend(() => {
      if (blocked) {
        throw new DOMException('Site data is blocked', 'SecurityError');
      }
      return factory;
    });

    await expect(backend.get('notepad', 'text')).rejects.toThrow('Site data is blocked');

    blocked = false;

    await backend.set('notepad', 'text', 'Recovered');
    expect(await backend.get('notepad', 'text')).toBe('Recovered');
  });

  it('should reject when a value cannot be stored', async () => {
    const backend = createIndexedDBBackend(() => factory);

    await expect(backend.set('notepad', 'text', () => {})).rejects.toThrow(/could not be cloned/i);
  });
});
