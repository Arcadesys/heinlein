import {noteControls, type NoteRequest} from '../editorialNote';
// One-edit-at-a-time review screen for the persistent edit queue.
// Low vision first: large type, Before and After in separate labelled blocks,
// changes marked by strike/underline AND words ("Removed", "Added"), never by
// colour alone. Every action has a single-letter key.
import {accept, asNote, counts, reject, skip, views, worklist, type Filter, type ItemView, type QueueState, type SourceKind, type TextChange} from './model';

export interface EditQueueHost {
    state: QueueState;
    respond?(request: NoteRequest, path: string, from: number, to: number): Promise<void>;
    /** Current text of a manuscript file, including unsaved typing. Null if the file is gone. */
    textOf(file: string): string | null;
    /** Applies one change to the live document (editor buffer when open). */
    apply(change: TextChange): void;
    /** Persists the queue. */
    save(state: QueueState): void;
    /** Scrolls the editor to a passage. Optional. */
    reveal?(file: string, from: number, to: number): void;
    /** Whether edits to this file can be applied now (it is the open chapter). Default: yes. */
    canApply?(file: string): boolean;
    /** Opens a chapter so its edits can be applied. */
    openFile?(file: string): void;
}

const SOURCE_NAMES: Record<SourceKind, string> = {github: 'GitHub', swarm: 'Editor swarm', claude: 'Claude'};

function el<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, ...kids: (Node | string)[]): HTMLElementTagNameMap[K] {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
        if (k === 'class') n.className = v; else n.setAttribute(k, v);
    }
    n.append(...kids);
    return n;
}

function keyButton(label: string, key: string, action: () => void, primary = false): HTMLButtonElement {
    const b = el('button', {type: 'button', class: primary ? 'primary eq-action' : 'eq-action', 'aria-keyshortcuts': key.toUpperCase(), 'data-key': key});
    b.append(el('span', {class: 'eq-action-label'}, label), el('kbd', {}, key.toUpperCase()));
    b.addEventListener('click', action);
    return b;
}

/** Visible stand-ins so a cut paragraph break or space is never invisible. */
function visible(s: string): string {
    return s.replace(/\n\n+/g, ' ¶ ').replace(/\n/g, ' ↵ ');
}

function passage(kind: 'before' | 'after', v: ItemView, text: string): HTMLElement {
    const {anchor, replacement} = v.item;
    const isBefore = kind === 'before';
    const changed = isBefore ? anchor.target : (replacement ?? '');
    const block = el('section', {class: `eq-block eq-${kind}`, 'aria-label': isBefore ? 'Before' : 'After'});
    const live = v.located.kind === 'found' || v.located.kind === 'applied';
    const title = live
        ? (isBefore ? 'Before (your text now)' : 'After (if you accept)')
        : (isBefore ? 'What this edit expected' : 'What it would have changed it to');
    block.append(el('h4', {class: 'eq-block-title'}, title));
    const p = el('p', {class: 'eq-prose'});
    // Show a little of the current context, trimmed to whole words.
    let lead = anchor.before, tail = anchor.after;
    if (v.located.kind === 'found') {
        lead = text.slice(Math.max(0, v.located.from - anchor.before.length), v.located.from);
        tail = text.slice(v.located.to, v.located.to + anchor.after.length);
    }
    p.append(el('span', {class: 'eq-context'}, '…' + lead));
    if (changed) {
        const mark = el(isBefore ? 'del' : 'ins', {class: 'eq-change'});
        mark.append(el('span', {class: 'sr-only'}, isBefore ? ' removed: ' : ' added: '), visible(changed));
        p.append(mark);
    } else {
        p.append(el('span', {class: 'eq-gap'}, isBefore ? '[nothing here yet]' : '[removed]'));
    }
    p.append(el('span', {class: 'eq-context'}, tail + '…'));
    block.append(p);
    if (changed) block.append(el('p', {class: 'eq-what'}, isBefore ? `Removed: “${visible(changed).trim()}”` : `Added: “${visible(changed).trim()}”`));
    return block;
}

export function createEditQueuePanel(host: EditQueueHost) {
    const root = el('section', {class: 'edit-queue', 'aria-labelledby': 'edit-queue-title', tabindex: '-1'});
    const filter: Filter = {};
    let editing = false;
    let status = '';
    let renderedText = '';

    function list() {
        const all = views(host.state, f => host.textOf(f));
        return {all, work: worklist(all, filter)};
    }

    function act(fn: () => void, done: string) {
        try { fn(); status = done; } catch (e) { status = (e as Error).message; }
        host.save(host.state);
        editing = false;
        render();
        root.querySelector<HTMLElement>('.eq-actions .eq-action')?.focus();
    }

    function apply(change: TextChange | null) { if (change) host.apply(change); }

    function filters(all: ItemView[]) {
        const chapters = [...new Set(all.map(v => v.item.chapter))];
        const sources = [...new Set(all.map(v => v.item.source.kind))];
        const row = el('div', {class: 'eq-filters'});
        const chapter = el('select', {'aria-label': 'Chapter'});
        chapter.append(el('option', {value: ''}, 'All chapters'), ...chapters.map(c => el('option', {value: c}, c)));
        chapter.value = filter.chapter ?? '';
        chapter.addEventListener('change', () => { filter.chapter = chapter.value || undefined; render(); });
        const source = el('select', {'aria-label': 'Source'});
        source.append(el('option', {value: ''}, 'All sources'), ...sources.map(s => el('option', {value: s}, SOURCE_NAMES[s])));
        source.value = filter.source ?? '';
        source.addEventListener('change', () => { filter.source = (source.value || undefined) as SourceKind | undefined; render(); });
        row.append(el('label', {}, 'Chapter ', chapter), el('label', {}, 'Source ', source));
        return row;
    }

    function render() {
        const {all, work} = list();
        const c = counts(all);
        const current = work[0];
        root.replaceChildren();
        const header = el('header', {class: 'eq-header'});
        header.append(el('h3', {id: 'edit-queue-title'}, 'Edit queue'));
        const left = work.length;
        const staleLeft = work.filter(v => v.status === 'stale').length;
        header.append(el('p', {class: 'eq-count', 'aria-live': 'polite'},
            el('strong', {}, `${left} left`),
            staleLeft ? ` · ${staleLeft} need a fresh look` : '',
            ` · ${c.accepted} accepted · ${c.rejected} rejected`));
        root.append(header, filters(all));
        if (status) root.append(el('p', {class: 'eq-status', role: 'status'}, status));
        if (!current) {
            root.append(el('p', {class: 'eq-empty'}, filter.chapter || filter.source ? 'Nothing left with these filters.' : 'Nothing left to review.'));
            return;
        }
        const {item} = current;
        const text = host.textOf(item.file) ?? '';
        renderedText = text;
        const card = el('article', {class: `eq-card eq-${current.status}`, 'data-item': item.id});
        const meta = el('p', {class: 'eq-meta'});
        meta.append(el('span', {class: 'eq-source'}, `${SOURCE_NAMES[item.source.kind]}: ${item.source.label}`), ` · ${item.chapter}`);
        card.append(meta);
        if (current.status === 'stale') {
            card.append(el('p', {class: 'eq-stale', role: 'note'},
                el('strong', {}, 'Your text changed here. '),
                current.located.kind === 'ambiguous'
                    ? `These words now appear ${current.located.count} times, so Heinlein cannot tell which one this edit meant.`
                    : 'The words this edit targets are no longer in the chapter. Reject it, or keep it for later.'));
        }
        card.append(el('p', {class: 'eq-reason'}, item.reason));
        const actions = el('div', {class: 'eq-actions'});
        const here = host.canApply?.(item.file) ?? true;
        if (!here) {
            card.append(el('p', {class: 'eq-kind'}, 'This edit is in another chapter. Open it to decide.'));
            if (item.replacement !== null) card.append(passage('before', current, text), passage('after', current, text));
            else if (item.anchor.target) card.append(passageOnly(item.anchor.target));
            if (host.openFile) actions.append(keyButton('Open this chapter', 'o', () => host.openFile!(item.file), true));
            actions.append(keyButton('Reject', 'r', () => act(() => reject(item), 'Rejected.')));
        } else if (item.replacement === null) {
            card.append(el('p', {class: 'eq-kind'}, 'Question. No text fix is attached.'));
            if (item.anchor.target) card.append(passageOnly(item.anchor.target));
            if (current.status !== 'stale') {
                if (/\.(md|markdown)$/.test(item.file)) actions.append(keyButton('Add as margin note', 'a', () => act(() => apply(asNote(current)), 'Added a margin note.'), true));
                actions.append(keyButton('Mark done', 'd', () => act(() => apply(accept(current)), 'Marked done.')));
            }
            actions.append(keyButton('Dismiss', 'r', () => act(() => reject(item), 'Dismissed.')));
        } else {
            card.append(passage('before', current, text), passage('after', current, text));
            if (current.status !== 'stale') {
                actions.append(keyButton('Accept', 'a', () => act(() => apply(accept(current)), 'Accepted.'), true));
                actions.append(keyButton('Edit, then accept', 'e', () => { editing = true; renderEditor(card, current); }));
            }
            actions.append(keyButton('Reject', 'r', () => act(() => reject(item), 'Rejected.')));
        }
        actions.append(keyButton('Skip for now', 's', () => act(() => skip(item), 'Skipped. It will come back at the end.')));
        if (here && host.reveal && current.located.kind === 'found') {
            const at = current.located;
            actions.append(keyButton('Show in chapter', 'g', () => host.reveal!(item.file, at.from, at.to)));
        }
        const respond = host.respond, at = current.located;
        if (respond && here && item.source.kind !== 'github' && current.status === 'pending' && at.kind === 'found') {
            const note = item.replacement === null ? item.reason : item.reason + '\nProposed wording — ' + item.replacement;
            card.append(noteControls(note, request => {
                if (host.textOf(item.file) !== text || item.decision !== 'pending')
                    throw new Error('The passage changed. Reopen the queue.');
                return respond(request, item.file, at.from, at.to);
            }, at.to > at.from));
        }
        card.append(actions);
        root.append(card);
    }

    function passageOnly(target: string) {
        const block = el('section', {class: 'eq-block eq-before', 'aria-label': 'Passage'});
        block.append(el('h4', {class: 'eq-block-title'}, 'Passage'), el('p', {class: 'eq-prose'}, visible(target)));
        return block;
    }

    function renderEditor(card: HTMLElement, current: ItemView) {
        const box = el('div', {class: 'eq-edit'});
        const area = el('textarea', {class: 'eq-edit-text', 'aria-label': 'Your version of this edit', rows: '4'});
        area.value = current.item.replacement ?? '';
        const save = keyButton('Accept my version', '⌘↵', () => act(() => apply(accept(current, area.value)), 'Accepted your version.'), true);
        const cancel = keyButton('Cancel', 'esc', () => { editing = false; render(); });
        area.addEventListener('keydown', e => {
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); save.click(); }
            if (e.key === 'Escape') { e.preventDefault(); cancel.click(); }
        });
        box.append(el('label', {class: 'eq-block-title'}, 'Your version'), area, el('div', {class: 'eq-actions'}, save, cancel));
        card.querySelector('.eq-actions')!.replaceWith(box);
        area.focus();
    }

    root.addEventListener('keydown', e => {
        if (editing || e.metaKey || e.ctrlKey || e.altKey) return;
        const target = e.target as HTMLElement;
        if (target.closest('select, textarea, input')) return;
        const button = root.querySelector<HTMLButtonElement>(`.eq-card button[data-key="${e.key.toLowerCase()}"]`);
        if (button) { e.preventDefault(); button.click(); }
    });

    render();
    return {element: root, refresh: () => {
        if (editing) return;
        const draft = root.querySelector<HTMLTextAreaElement>('.editorial-note-actions textarea');
        const id = root.querySelector<HTMLElement>('.eq-card')?.dataset.item;
        if (draft?.value && id) {
            const first = list().work[0];
            if (first?.item.id === id && first.status === 'pending' && host.textOf(first.item.file) === renderedText) return;
        }
        // Redrawing replaces the buttons. Keep keyboard focus, so the next key still acts, but only on the same edit.
        const key = root.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.key : undefined;
        render();
        if (key && root.querySelector<HTMLElement>('.eq-card')?.dataset.item === id) root.querySelector<HTMLElement>(`.eq-card button[data-key="${key}"]`)?.focus();
    }};
}
