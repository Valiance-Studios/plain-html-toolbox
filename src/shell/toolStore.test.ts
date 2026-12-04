import {describe, expect, it} from 'vite-plus/test';
import {createMemoryBackend} from './testDoubles';
import {createToolStore} from './toolStore';

describe('createToolStore', () => {
  it("should keep each tool's records apart", async () => {
    const backend = createMemoryBackend();
    const notepad = createToolStore(backend, 'notepad');
    const doodlepad = createToolStore(backend, 'doodlepad');

    await notepad.set('text', 'Notes');
    await doodlepad.set('text', 'Sketch');

    expect(await notepad.get('text')).toBe('Notes');
    expect(await doodlepad.get('text')).toBe('Sketch');
    expect(backend.records.get('notepad:text')).toBe('Notes');
  });

  it('should give undefined for a key that was never set', async () => {
    expect(await createToolStore(createMemoryBackend(), 'notepad').get('missing')).toBeUndefined();
  });
});
