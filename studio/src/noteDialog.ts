import {toolIcon} from './annotationTools';
import {noteProblem} from './authorComments';

export interface NoteDialogHooks {
  /** The highlighted passage, or empty for a note at the cursor. */
  quote: string;
  /** Insert (or save) the note. Return a message to keep the box open, or null when done. */
  add(note: string): string | null;
  closed?(): void;
  /** Editing an existing note: its current words. */
  initial?: string;
  /** An X: the reason is optional, and the words say so. */
  removal?: boolean;
  /** Editing: the note's number, shown in the title. */
  number?: number;
  /** Editing: remove the note and its marks, keeping the words. */
  done?(): string | null;
  /** Editing an X: delete the words along with it. */
  remove?(): string | null;
  /** Viewport rectangle of the marked text; the box opens just below it (or above, near the bottom). */
  anchor?: {left: number; top: number; bottom: number} | null;
}

const QUOTE_LIMIT = 90;

/**
 * The quick red-pen box. It opens beside the marked line rather than over the
 * page, edits nothing until the note is saved, and closes itself on Return.
 */
export function openNoteDialog(root: HTMLElement, hooks: NoteDialogHooks) {
  const editing = hooks.initial !== undefined, removal = Boolean(hooks.removal);
  const dialog = document.createElement('dialog'); dialog.className = 'note-dialog'; dialog.setAttribute('aria-labelledby', 'note-dialog-title');
  const title = document.createElement('h2'); title.id = 'note-dialog-title';
  const number = hooks.number ? ` ${hooks.number}` : '';
  title.textContent = removal ? (editing ? `Edit X${number}` : 'X out these words') : editing ? `Edit note${number}` : 'Sticky note';
  title.prepend(toolIcon(removal ? 'x' : 'sticky'));
  const passage = hooks.quote.trim().replace(/\s+/g, ' ');
  const quote = document.createElement('p'); quote.className = 'note-dialog-quote muted';
  quote.textContent = !passage ? 'At the cursor' : `On “${passage.length > QUOTE_LIMIT ? `${passage.slice(0, QUOTE_LIMIT)}…` : passage}”`;
  const label = document.createElement('label'); label.className = 'note-dialog-label'; label.textContent = removal ? 'Why remove them? (optional)' : 'Your note';
  const input = document.createElement('textarea'); input.rows = 2; input.className = 'note-dialog-input';
  input.placeholder = removal ? 'repeats the last scene' : 'colder / wait, what?';
  if (editing) input.value = hooks.initial!.trim();
  label.append(input);
  const help = document.createElement('p'); help.className = 'note-dialog-help';
  help.textContent = removal ? 'Return saves · Esc cancels. The words stay in your book until you delete them.' : 'Return saves · Shift+Return new line · Esc cancels. Never exported.';
  const error = document.createElement('p'); error.className = 'note-dialog-error error'; error.setAttribute('role', 'alert'); error.hidden = true;
  const actions = document.createElement('div'); actions.className = 'dialog-actions';
  const add = document.createElement('button'); add.type = 'button'; add.className = 'primary'; add.textContent = editing ? 'Save' : removal ? 'X out' : 'Add note';
  const cancel = document.createElement('button'); cancel.type = 'button'; cancel.textContent = 'Cancel';
  if (hooks.done) {
    const done = document.createElement('button'); done.type = 'button'; done.className = 'note-done'; done.textContent = removal ? 'Keep these words' : 'Mark done';
    done.title = removal ? 'Remove the X. Your words stay exactly as they are.' : 'Remove this note and its underline. Your words stay exactly as they are.';
    done.addEventListener('click', () => { const refused = hooks.done!(); if (refused) show(refused); else close(); });
    actions.append(done);
  }
  if (hooks.remove) {
    const remove = document.createElement('button'); remove.type = 'button'; remove.className = 'note-delete'; remove.textContent = 'Delete these words';
    remove.title = 'Delete the words and the X. Undo brings them back.';
    remove.addEventListener('click', () => { const refused = hooks.remove!(); if (refused) show(refused); else close(); });
    actions.append(remove);
  }
  actions.append(cancel, add);
  dialog.append(title, quote, label, help, error, actions);

  let done = false;
  const close = () => {
    if (done) return; done = true;
    document.removeEventListener('pointerdown', outside, true);
    if (dialog.open && typeof dialog.close === 'function') dialog.close();
    dialog.remove(); hooks.closed?.();
  };
  const show = (message: string) => { error.textContent = message; error.hidden = false; input.focus(); };
  const submit = () => {
    const problem = removal && !input.value.trim() ? null : noteProblem(input.value); if (problem) { show(problem); return; }
    const refused = hooks.add(input.value); if (refused) { show(refused); return; }
    close();
  };
  // A click elsewhere on the page cancels, like putting the pen down.
  const outside = (event: Event) => { if (!dialog.contains(event.target as Node)) close(); };
  add.addEventListener('click', submit);
  cancel.addEventListener('click', close);
  dialog.addEventListener('cancel', event => { event.preventDefault(); close(); });
  dialog.addEventListener('keydown', event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); } });
  input.addEventListener('input', () => { error.hidden = true; });
  input.addEventListener('keydown', event => {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) { event.preventDefault(); submit(); }
  });
  root.append(dialog);
  if (typeof dialog.show === 'function') dialog.show(); else dialog.setAttribute('open', '');
  place(dialog, hooks.anchor ?? null);
  document.addEventListener('pointerdown', outside, true);
  input.focus(); if (editing) input.select();
  return {element: dialog, close};
}

function place(dialog: HTMLElement, anchor: NoteDialogHooks['anchor']) {
  const width = dialog.offsetWidth || 480, height = dialog.offsetHeight || 220;
  const viewW = window.innerWidth || 1024, viewH = window.innerHeight || 768;
  if (!anchor) { dialog.style.left = `${Math.max(16, (viewW - width) / 2)}px`; dialog.style.top = `${Math.max(16, viewH * 0.25)}px`; return; }
  const below = anchor.bottom + 10, above = anchor.top - height - 10;
  const top = below + height <= viewH - 12 || above < 12 ? below : above;
  dialog.style.left = `${Math.min(Math.max(16, anchor.left), Math.max(16, viewW - width - 16))}px`;
  dialog.style.top = `${Math.max(12, Math.min(top, viewH - height - 12))}px`;
}
