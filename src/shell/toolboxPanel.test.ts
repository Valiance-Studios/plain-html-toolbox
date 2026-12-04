import type {ToolDefinition, ToolOption} from '@tools/types';

import {afterEach, beforeEach, describe, expect, it, vi} from 'vite-plus/test';
import indexHtml from '../../index.html?raw';
import {ColorSchemeController} from './colorScheme';
import {createPreferenceStore} from './storage';
import {createTestServices} from './testDoubles';
import {Toolbox} from './toolbox';
import {ToolboxPanel} from './toolboxPanel';

describe('ToolboxPanel', () => {
  let view: string;
  let toolbox: Toolbox;
  let colorScheme: ColorSchemeController;

  const viewOption: ToolOption = {
    id: 'view',
    label: 'View',
    choices: [
      {value: 'basic', label: 'Basic'},
      {value: 'scientific', label: 'Scientific'},
    ],
    value: () => view,
    select: (value) => {
      view = value;
    },
  };

  const tools: ToolDefinition[] = [
    {
      id: 'calculator',
      name: 'Calculator',
      icon: '<svg class="test-icon"></svg>',
      load: () => Promise.resolve({mount: () => ({options: [viewOption], destroy: () => {}})}),
    },
    {
      id: 'notepad',
      name: 'Notepad',
      icon: '<svg></svg>',
      load: () => Promise.resolve({mount: () => ({options: [], destroy: () => {}})}),
    },
  ];

  const panel = (): HTMLDialogElement => document.querySelector('.toolbox__panel') as HTMLDialogElement;
  const links = (): HTMLAnchorElement[] => [...panel().querySelectorAll<HTMLAnchorElement>('.toolbox__tool-link')];
  const optionsSection = (): HTMLElement => panel().querySelector('.toolbox__section--options') as HTMLElement;

  // The real index.html, so the panel is tested against the markup and templates it ships with.
  beforeEach(async () => {
    document.documentElement.innerHTML = new DOMParser().parseFromString(
      indexHtml,
      'text/html',
    ).documentElement.innerHTML;
    history.replaceState(null, '', '/calculator');
    localStorage.clear();
    view = 'basic';

    vi.stubGlobal('matchMedia', () => ({matches: true, addEventListener: () => {}}));

    const store = createPreferenceStore();
    colorScheme = new ColorSchemeController(store);
    toolbox = new Toolbox(
      tools,
      {
        stage: document.querySelector('.toolbox__stage') as HTMLElement,
        title: document.querySelector('.toolbox__title') as HTMLElement,
      },
      store,
      createTestServices(),
    );
    new ToolboxPanel(panel(), toolbox, colorScheme);
    await toolbox.start();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('should link to every tool, marking the current one', () => {
    expect(links().map((link) => [link.textContent?.trim(), link.getAttribute('href')])).toEqual([
      ['Calculator', '/calculator'],
      ['Notepad', '/notepad'],
    ]);
    expect(links()[0].getAttribute('aria-current')).toBe('page');
    expect(links()[1].hasAttribute('aria-current')).toBe(false);
    expect(links()[0].querySelector('.test-icon')).not.toBeNull();
  });

  it("should show the current tool's options, with its current choice selected", () => {
    expect(optionsSection().hidden).toBe(false);
    expect(optionsSection().querySelector('.toolbox__section-title')?.textContent).toBe('Calculator options');

    const inputs = [...optionsSection().querySelectorAll<HTMLInputElement>('input')];
    expect(inputs.map((input) => [input.value, input.checked])).toEqual([
      ['basic', true],
      ['scientific', false],
    ]);
  });

  it('should pass a chosen option to the tool', () => {
    const scientific = optionsSection().querySelector<HTMLInputElement>('input[value="scientific"]');
    scientific?.click();

    expect(view).toBe('scientific');
  });

  it("should refresh the options when it opens, in case the tool's own keys changed them", () => {
    view = 'scientific';
    panel().dispatchEvent(Object.assign(new Event('command'), {command: 'show-modal'}));

    expect(optionsSection().querySelector<HTMLInputElement>('input[value="scientific"]')?.checked).toBe(true);
  });

  it('should show the system theme and apply a chosen one', () => {
    const theme = panel().querySelector('.toolbox__choices--theme') as HTMLFieldSetElement;

    expect(theme.querySelector<HTMLInputElement>('input[value="system"]')?.checked).toBe(true);
    expect(theme.querySelector('.toolbox__choice-detail')?.textContent).toBe('(currently dark)');

    theme.querySelector<HTMLInputElement>('input[value="light"]')?.click();

    expect(colorScheme.preference()).toBe('light');
    expect(document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]')?.content).toBe('light');
  });

  it('should keep key presses inside it from reaching the tool', () => {
    const toolListener = vi.fn<() => void>();
    window.addEventListener('keydown', toolListener);

    links()[0].dispatchEvent(new KeyboardEvent('keydown', {key: '5', bubbles: true}));
    window.removeEventListener('keydown', toolListener);

    expect(toolListener).not.toHaveBeenCalled();
  });
});
