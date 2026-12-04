import type {NoteSummary} from './notes';

function isSameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

/**
 * The time for a note changed today, such as `10:42`, and the date for one changed earlier, such as `3 Dec 2026`.
 */
export function formatUpdated(updated: number, now: Date): string {
  const date = new Date(updated);
  const format = isSameDay(date, now)
    ? new Intl.DateTimeFormat(undefined, {timeStyle: 'short'})
    : new Intl.DateTimeFormat(undefined, {dateStyle: 'medium'});
  return format.format(date);
}

/**
 * Fills the notes list from `template`: one button per note, with its icon, title, and time. Each button's
 * `data-note-id` names its note, and the open note's has `aria-current`.
 */
export function renderNoteList(
  list: HTMLElement,
  template: HTMLTemplateElement,
  notes: readonly NoteSummary[],
  currentId: string,
  now: Date,
): void {
  list.replaceChildren(
    ...notes.map((note) => {
      const item = template.content.cloneNode(true) as DocumentFragment;
      const button = item.querySelector<HTMLButtonElement>('.notepad__note');
      if (button) {
        button.dataset.noteId = note.id;
        if (note.id === currentId) {
          button.setAttribute('aria-current', 'true');
        }
      }

      item.querySelectorAll<SVGElement>('[data-mode]').forEach((icon) => {
        if (icon.dataset.mode !== note.mode) {
          icon.remove();
        }
      });

      const title = item.querySelector('.notepad__note-title');
      if (title) {
        title.textContent = note.title;
      }

      const time = item.querySelector<HTMLTimeElement>('.notepad__note-time');
      if (time) {
        time.dateTime = new Date(note.updated).toISOString();
        time.textContent = formatUpdated(note.updated, now);
      }

      return item;
    }),
  );
}
