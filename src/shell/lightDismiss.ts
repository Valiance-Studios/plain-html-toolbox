/**
 * Closes a modal dialog on a click outside it, where the browser doesn't support `closedby="any"` (Safari, so far).
 * Esc and the dialog's own buttons still close it without this.
 */
export function addLightDismissFallback(dialog: HTMLDialogElement, signal?: AbortSignal): void {
  if ('closedBy' in HTMLDialogElement.prototype) {
    return;
  }

  // The pointer position, not the event target: the dialog is also the target for its own padding.
  const isOutside = (event: PointerEvent): boolean => {
    const rect = dialog.getBoundingClientRect();
    return (
      event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom
    );
  };

  let pressedOutside = false;
  dialog.addEventListener(
    'pointerdown',
    (event) => {
      pressedOutside = isOutside(event);
    },
    {signal},
  );
  dialog.addEventListener(
    'pointerup',
    (event) => {
      if (pressedOutside && isOutside(event)) {
        dialog.close();
      }
    },
    {signal},
  );
}
