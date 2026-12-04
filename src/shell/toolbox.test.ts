import type {MountedTool, ToolDefinition, ToolModule} from '@tools/types';
import type {PreferenceStore} from './storage';

import {afterEach, beforeEach, describe, expect, it, vi} from 'vite-plus/test';
import {STORAGE_KEYS} from './storage';
import {createTestServices} from './testDoubles';
import {resolveInitialTool, Toolbox, toolForPath} from './toolbox';

function fakeTool(id: string, load?: () => Promise<ToolModule>): ToolDefinition {
  return {
    id,
    name: id[0].toUpperCase() + id.slice(1),
    icon: '<svg></svg>',
    load:
      load ??
      (() =>
        Promise.resolve({
          mount: (host: HTMLElement): MountedTool => {
            host.textContent = `${id} tool`;
            return {options: [], destroy: vi.fn<() => void>()};
          },
        })),
  };
}

function memoryStore(initial: Record<string, string> = {}): PreferenceStore {
  const values = new Map(Object.entries(initial));
  return {
    get: (key) => values.get(key) ?? null,
    set: (key, value) => values.set(key, value),
    remove: (key) => values.delete(key),
  };
}

const calculator = fakeTool('calculator');
const notepad = fakeTool('notepad');
const tools = [calculator, notepad];

describe('toolForPath', () => {
  it.each([
    ['/notepad', notepad],
    ['/notepad/', notepad],
    ['/calculator', calculator],
    ['/', undefined],
    ['/unknown', undefined],
    ['/notepad/extra', undefined],
  ])('should map %s to its tool', (pathname, expected) => {
    expect(toolForPath(tools, pathname)).toBe(expected);
  });
});

describe('resolveInitialTool', () => {
  it('should prefer the tool the URL names', () => {
    expect(resolveInitialTool(tools, '/notepad', 'calculator')).toBe(notepad);
  });

  it('should fall back to the last tool used', () => {
    expect(resolveInitialTool(tools, '/', 'notepad')).toBe(notepad);
  });

  it('should fall back to the first tool when the last one no longer exists', () => {
    expect(resolveInitialTool(tools, '/', 'removed-tool')).toBe(calculator);
    expect(resolveInitialTool(tools, '/', null)).toBe(calculator);
  });

  it('should fail clearly with no tools', () => {
    expect(() => resolveInitialTool([], '/', null)).toThrow('no tools');
  });
});

describe('Toolbox', () => {
  let stage: HTMLElement;
  let title: HTMLElement;

  beforeEach(() => {
    document.body.innerHTML = '<h1 class="title" tabindex="-1">Toolbox</h1><main class="stage"></main>';
    stage = document.querySelector('.stage') as HTMLElement;
    title = document.querySelector('.title') as HTMLElement;
    history.replaceState(null, '', '/');
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should start on the last tool used and give it its own URL', async () => {
    const store = memoryStore({[STORAGE_KEYS.lastTool]: 'notepad'});
    const toolbox = new Toolbox(tools, {stage, title}, store, createTestServices());

    await toolbox.start();

    expect(location.pathname).toBe('/notepad');
    expect(stage.textContent).toBe('notepad tool');
    expect(title.textContent).toBe('Notepad');
    expect(document.title).toBe('Notepad · Toolbox');
    expect(toolbox.currentTool()).toBe(notepad);
  });

  it('should keep the query string and hash when it rewrites the URL', async () => {
    history.replaceState(null, '', '/?source=home#top');
    await new Toolbox(tools, {stage, title}, memoryStore(), createTestServices()).start();

    expect(location.pathname + location.search + location.hash).toBe('/calculator?source=home#top');
  });

  it('should remember the tool it shows', async () => {
    const store = memoryStore();
    history.replaceState(null, '', '/notepad');

    await new Toolbox(tools, {stage, title}, store, createTestServices()).start();

    expect(store.get(STORAGE_KEYS.lastTool)).toBe('notepad');
  });

  it("should give a tool a store for its own records, in the toolbox's storage backend", async () => {
    const services = createTestServices();
    const withStore = fakeTool('notepad', () =>
      Promise.resolve({
        mount: (_host, {store}) => {
          void store.set('text', 'Saved');
          return {options: [], destroy: () => {}};
        },
      }),
    );

    await new Toolbox([withStore], {stage, title}, memoryStore(), services).start();

    expect(await services.storage.get('notepad', 'text')).toBe('Saved');
  });

  it('should tell listeners once the tool is shown, and expose its options', async () => {
    const option = {id: 'view', label: 'View', choices: [], value: () => '', select: () => {}};
    const withOptions = fakeTool('calculator', () =>
      Promise.resolve({mount: () => ({options: [option], destroy: () => {}})}),
    );
    const toolbox = new Toolbox([withOptions], {stage, title}, memoryStore(), createTestServices());
    const listener = vi.fn<() => void>(() => expect(toolbox.currentOptions()).toEqual([option]));
    toolbox.onChange(listener);

    await toolbox.start();

    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('should explain when a tool fails to load', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const broken = fakeTool('calculator', () => Promise.reject(new Error('offline')));

    const toolbox = new Toolbox([broken], {stage, title}, memoryStore(), createTestServices());
    await toolbox.start();

    expect(stage.querySelector('[role="alert"]')?.textContent).toContain("Calculator couldn't load");
    expect(toolbox.currentOptions()).toEqual([]);
  });

  it('should explain when a tool fails to start', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const broken = fakeTool('calculator', () =>
      Promise.resolve({
        mount: () => {
          throw new Error('missing markup');
        },
      }),
    );

    await new Toolbox([broken], {stage, title}, memoryStore(), createTestServices()).start();

    expect(stage.querySelector('[role="alert"]')).not.toBeNull();
  });
});
