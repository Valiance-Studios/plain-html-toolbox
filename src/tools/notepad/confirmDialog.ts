import {requireElement} from '@lib/dom';
import {addLightDismissFallback} from '@shell/lightDismiss';

export interface DialogAction {
  /**
   * What `ask()` resolves with when this button closes the dialog.
   */
  readonly value: string;
  readonly label: string;
  readonly tone?: 'primary' | 'danger';
}

export interface DialogContent {
  readonly title: string;
  readonly text: string;

  /**
   * The buttons, in order. The first has focus when the dialog opens, so make it the safe choice.
   */
  readonly actions: readonly DialogAction[];
}

/**
 * A modal dialog that asks a question and resolves with the button chosen. One `<dialog>` serves every question.
 */
export class ConfirmDialog {
  private dialog: HTMLDialogElement;
  private title: HTMLElement;
  private text: HTMLElement;
  private actions: HTMLElement;

  constructor(dialog: HTMLDialogElement, signal: AbortSignal) {
    this.dialog = dialog;
    this.title = requireElement(dialog, '.notepad__dialog-title');
    this.text = requireElement(dialog, '.notepad__dialog-text');
    this.actions = requireElement(dialog, '.notepad__dialog-actions');

    addLightDismissFallback(dialog, signal);
  }

  isOpen(): boolean {
    return this.dialog.open;
  }

  /**
   * Shows the question, and resolves with the chosen action's `value`, or `''` if the dialog was dismissed.
   */
  ask({title, text, actions}: DialogContent): Promise<string> {
    const doc = this.dialog.ownerDocument;
    this.title.textContent = title;
    this.text.textContent = text;
    this.actions.replaceChildren(
      ...actions.map((action, index) => {
        const button = doc.createElement('button');
        button.type = 'submit';
        button.className = action.tone ? `notepad__button notepad__button--${action.tone}` : 'notepad__button';
        button.value = action.value;
        button.textContent = action.label;
        button.autofocus = index === 0;
        return button;
      }),
    );

    this.dialog.returnValue = '';
    this.dialog.showModal();

    return new Promise((resolve) => {
      this.dialog.addEventListener('close', () => resolve(this.dialog.returnValue), {once: true});
    });
  }

  close(): void {
    if (this.dialog.open) {
      this.dialog.close();
    }
  }
}
