import type {ToolOption} from '@tools/types';
import type {ColorScheme, ColorSchemeController, ColorSchemePreference} from './colorScheme';
import type {Toolbox} from './toolbox';

import {toolPath} from './toolbox';

function requireElement<T extends Element>(root: ParentNode, selector: string): T {
  const element = root.querySelector<T>(selector);
  if (!element) {
    throw new Error(`Cannot set up the toolbox panel: "${selector}" query returned null.`);
  }

  return element;
}

// Matches the Light and Dark choices beside the System one.
const COLOR_SCHEME_NAMES: Record<ColorScheme, string> = {
  light: 'Light',
  dark: 'Dark',
};

function isColorSchemePreference(value: string): value is ColorSchemePreference {
  return value === 'system' || value === 'light' || value === 'dark';
}

/**
 * The toolbox's modal panel: the tool list, the current tool's options, and the theme.
 *
 * It's a native `<dialog>` opened with `showModal()` by an invoker button in `index.html`, so the browser handles
 * focus, Esc, and returning focus to the button. `closedby="any"` adds closing by clicking outside it.
 */
export class ToolboxPanel {
  private dialog: HTMLDialogElement;
  private toolbox: Toolbox;
  private colorScheme: ColorSchemeController;
  private toolLinks = new Map<string, HTMLAnchorElement>();

  constructor(dialog: HTMLDialogElement, toolbox: Toolbox, colorScheme: ColorSchemeController) {
    this.dialog = dialog;
    this.toolbox = toolbox;
    this.colorScheme = colorScheme;

    this.renderToolList();
    this.initThemeChoices();
    this.isolateKeys();
    this.addLightDismissFallback();

    toolbox.onChange(() => {
      this.markCurrentTool();
      this.renderToolOptions();
    });

    // Options can change while the panel is closed, such as the calculator's view through its own key.
    dialog.addEventListener('command', (event) => {
      if ((event as CommandEvent).command === 'show-modal') {
        this.syncToolOptions();
      }
    });
  }

  private renderToolList(): void {
    const list = requireElement<HTMLUListElement>(this.dialog, '.toolbox__tools');
    const template = requireElement<HTMLTemplateElement>(document, '#toolbox-tool-item');

    for (const tool of this.toolbox.allTools) {
      const item = template.content.cloneNode(true) as DocumentFragment;
      const link = requireElement<HTMLAnchorElement>(item, '.toolbox__tool-link');

      link.href = toolPath(tool);
      requireElement(item, '.toolbox__tool-icon').innerHTML = tool.icon;
      requireElement(item, '.toolbox__tool-name').textContent = tool.name;

      // The link navigates as usual; the panel just gets out of the way.
      link.addEventListener('click', () => this.dialog.close());

      this.toolLinks.set(tool.id, link);
      list.append(item);
    }
  }

  private markCurrentTool(): void {
    const current = this.toolbox.currentTool();

    for (const [id, link] of this.toolLinks) {
      if (id === current?.id) {
        link.setAttribute('aria-current', 'page');
      } else {
        link.removeAttribute('aria-current');
      }
    }
  }

  private renderToolOptions(): void {
    const section = requireElement<HTMLElement>(this.dialog, '.toolbox__section--options');
    const groups = requireElement<HTMLElement>(section, '.toolbox__option-groups');
    const options = this.toolbox.currentOptions();
    const tool = this.toolbox.currentTool();

    requireElement(section, '.toolbox__section-title').textContent = `${tool?.name ?? 'Tool'} options`;
    groups.replaceChildren(...options.map((option) => this.renderOption(option)));
    section.hidden = options.length === 0;
  }

  private renderOption(option: ToolOption): DocumentFragment {
    const group = requireElement<HTMLTemplateElement>(document, '#toolbox-choice-group').content.cloneNode(
      true,
    ) as DocumentFragment;
    const fieldset = requireElement<HTMLFieldSetElement>(group, '.toolbox__choices');
    const choiceTemplate = requireElement<HTMLTemplateElement>(document, '#toolbox-choice');

    fieldset.dataset.option = option.id;
    requireElement(fieldset, '.toolbox__choices-legend').textContent = option.label;

    for (const choice of option.choices) {
      const item = choiceTemplate.content.cloneNode(true) as DocumentFragment;
      const input = requireElement<HTMLInputElement>(item, 'input');

      input.name = `tool-option-${option.id}`;
      input.value = choice.value;
      input.checked = option.value() === choice.value;
      input.addEventListener('change', () => option.select(choice.value));
      requireElement(item, '.toolbox__choice-label').textContent = choice.label;

      fieldset.append(item);
    }

    return group;
  }

  private syncToolOptions(): void {
    for (const option of this.toolbox.currentOptions()) {
      const inputs = this.dialog.querySelectorAll<HTMLInputElement>(`[data-option="${option.id}"] input`);
      inputs.forEach((input) => {
        input.checked = input.value === option.value();
      });
    }
  }

  private initThemeChoices(): void {
    const fieldset = requireElement<HTMLFieldSetElement>(this.dialog, '.toolbox__choices--theme');
    const systemLabel = requireElement<HTMLElement>(fieldset, '.toolbox__choice-detail');

    fieldset.addEventListener('change', (event) => {
      const {value} = event.target as HTMLInputElement;
      if (isColorSchemePreference(value)) {
        this.colorScheme.setPreference(value);
      }
    });

    const sync = (): void => {
      const preference = this.colorScheme.preference();
      fieldset.querySelectorAll<HTMLInputElement>('input').forEach((input) => {
        input.checked = input.value === preference;
      });
      systemLabel.textContent = `(${COLOR_SCHEME_NAMES[this.colorScheme.systemScheme()]})`;
    };

    this.colorScheme.onChange(sync);
    sync();
  }

  /**
   * Tools listen for keys on `window`, so keys pressed in the panel would otherwise also work the tool behind it.
   * Esc and Tab still do their usual jobs: those are default actions, not listeners.
   */
  private isolateKeys(): void {
    this.dialog.addEventListener('keydown', (event) => event.stopPropagation());
  }

  /**
   * Safari doesn't support `closedby` yet. Without this, Esc and the close button still work there.
   */
  private addLightDismissFallback(): void {
    if ('closedBy' in HTMLDialogElement.prototype) return;

    // The pointer position, not the event target: the dialog is also the target for its own padding.
    const isOutside = (event: PointerEvent): boolean => {
      const rect = this.dialog.getBoundingClientRect();
      return (
        event.clientX < rect.left ||
        event.clientX > rect.right ||
        event.clientY < rect.top ||
        event.clientY > rect.bottom
      );
    };

    let pressedOutside = false;
    this.dialog.addEventListener('pointerdown', (event) => {
      pressedOutside = isOutside(event);
    });
    this.dialog.addEventListener('pointerup', (event) => {
      if (pressedOutside && isOutside(event)) this.dialog.close();
    });
  }
}
