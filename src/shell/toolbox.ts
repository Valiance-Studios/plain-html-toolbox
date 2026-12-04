import type {MountedTool, ToolDefinition, ToolModule, ToolOption} from '@tools/types';
import type {FileAccess} from './files';
import type {PreferenceStore} from './storage';
import type {StorageBackend} from './toolStore';

import {STORAGE_KEYS} from './storage';
import {createToolStore} from './toolStore';

const APP_NAME = 'Toolbox';

export function toolPath(tool: ToolDefinition): string {
  return `/${tool.id}`;
}

export function toolForPath(tools: readonly ToolDefinition[], pathname: string): ToolDefinition | undefined {
  const segment = pathname.replace(/^\/+|\/+$/g, '');
  return tools.find((tool) => tool.id === segment);
}

/**
 * The tool a visit starts with: the one its URL names, otherwise the last one used, otherwise the first.
 */
export function resolveInitialTool(
  tools: readonly ToolDefinition[],
  pathname: string,
  lastToolId: string | null,
): ToolDefinition {
  const fromPath = toolForPath(tools, pathname);
  if (fromPath) {
    return fromPath;
  }

  const last = tools.find((tool) => tool.id === lastToolId);
  if (last) {
    return last;
  }

  const [first] = tools;
  if (!first) {
    throw new Error('The toolbox has no tools to show.');
  }

  return first;
}

export interface ToolboxElements {
  /**
   * Holds the current tool. It's the size container that tools' container queries measure.
   */
  stage: HTMLElement;

  /**
   * The page heading. It names the current tool, and takes focus after a switch so screen readers announce it.
   */
  title: HTMLElement;
}

/**
 * What the toolbox hands its tools. The storage backend is chosen here, so it can change without changing tools.
 */
export interface ToolServices {
  storage: StorageBackend;
  files: FileAccess;
}

/**
 * Shows one tool at a time, keeps the URL in step with it, and remembers it for the next visit.
 *
 * Each tool has its own path, such as `/calculator`. Where the Navigation API exists, links to those paths switch
 * tools in place. Elsewhere they load the page again, which starts on the linked tool, so links need no script.
 */
export class Toolbox {
  private tools: readonly ToolDefinition[];
  private elements: ToolboxElements;
  private store: PreferenceStore;
  private services: ToolServices;
  private win: Window;
  private active: {tool: ToolDefinition; mounted: MountedTool | null} | null = null;
  private request = 0;
  private listeners = new Set<() => void>();

  constructor(
    tools: readonly ToolDefinition[],
    elements: ToolboxElements,
    store: PreferenceStore,
    services: ToolServices,
    win: Window = window,
  ) {
    this.tools = tools;
    this.elements = elements;
    this.store = store;
    this.services = services;
    this.win = win;
  }

  get allTools(): readonly ToolDefinition[] {
    return this.tools;
  }

  currentTool(): ToolDefinition | null {
    return this.active?.tool ?? null;
  }

  currentOptions(): readonly ToolOption[] {
    return this.active?.mounted?.options ?? [];
  }

  /**
   * Calls the listener after each tool is shown. Returns a function that removes it.
   */
  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  async start(): Promise<void> {
    const {location, history} = this.win;
    const tool = resolveInitialTool(this.tools, location.pathname, this.store.get(STORAGE_KEYS.lastTool));

    // Before listening for navigations, which replaceState would otherwise trigger.
    if (location.pathname !== toolPath(tool)) {
      history.replaceState(history.state, '', toolPath(tool) + location.search + location.hash);
    }

    this.listenForNavigation();
    await this.show(tool, {animate: false, moveFocus: false});
  }

  private listenForNavigation(): void {
    const navigation = this.win.navigation;
    if (!navigation) {
      return;
    }

    navigation.addEventListener('navigate', (event) => {
      if (!event.canIntercept || event.hashChange || event.downloadRequest !== null || event.formData) {
        return;
      }

      const tool = toolForPath(this.tools, new URL(event.destination.url).pathname);
      if (!tool) {
        return;
      }

      event.intercept({
        handler: () => this.show(tool, {animate: true, moveFocus: true}),
      });
    });
  }

  private async show(
    tool: ToolDefinition,
    {animate, moveFocus}: {animate: boolean; moveFocus: boolean},
  ): Promise<void> {
    if (this.active?.tool === tool) {
      return;
    }

    // A later switch replaces this one if it arrives while this tool is still loading.
    const request = ++this.request;
    let module: ToolModule | null = null;

    try {
      module = await tool.load();
    } catch (error) {
      console.error(`Couldn't load the ${tool.name} tool.`, error);
    }

    if (request !== this.request) {
      return;
    }

    await this.swap(animate, () => {
      this.active?.mounted?.destroy();
      this.elements.stage.replaceChildren();

      const host = this.win.document.createElement('div');
      host.className = 'toolbox__tool';
      host.dataset.tool = tool.id;
      this.elements.stage.append(host);

      this.active = {tool, mounted: module ? this.mountInto(module, tool, host) : null};
      if (!this.active.mounted) {
        this.renderLoadError(tool, host);
      }

      this.elements.title.textContent = tool.name;
      this.win.document.title = `${tool.name} · ${APP_NAME}`;
    });

    this.store.set(STORAGE_KEYS.lastTool, tool.id);
    this.listeners.forEach((listener) => listener());

    if (moveFocus) {
      this.elements.title.focus();
    }
  }

  private mountInto(module: ToolModule, tool: ToolDefinition, host: HTMLElement): MountedTool | null {
    try {
      return module.mount(host, {
        store: createToolStore(this.services.storage, tool.id),
        files: this.services.files,
      });
    } catch (error) {
      console.error(`Couldn't start the ${tool.name} tool.`, error);
      host.replaceChildren();
      return null;
    }
  }

  private renderLoadError(tool: ToolDefinition, host: HTMLElement): void {
    const message = this.win.document.createElement('p');
    message.className = 'toolbox__error';
    message.setAttribute('role', 'alert');
    message.textContent = `${tool.name} couldn't load. Check your connection, then reload the page.`;
    host.append(message);
  }

  /**
   * Cross-fades from the old tool to the new one. The browser animates snapshots of each, on the GPU.
   */
  private async swap(animate: boolean, update: () => void): Promise<void> {
    const doc = this.win.document;
    if (!animate || typeof doc.startViewTransition !== 'function') {
      update();
      return;
    }

    await doc.startViewTransition(update).updateCallbackDone;
  }
}
