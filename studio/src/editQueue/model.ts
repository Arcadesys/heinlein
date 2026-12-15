// The persistent edit queue. Each item is one small change (or one question) for
// one file, anchored by content. Items are never dropped: an item whose target
// text changed becomes stale and stays visible until the author decides.
import {Anchor, locate, Located} from './anchor';

export type SourceKind = 'github' | 'swarm' | 'claude';
export type Decision = 'pending' | 'accepted' | 'rejected';
/** What the author sees. `stale` is computed from the current text, never stored. */
export type Status = Decision | 'stale';

export interface QueueSource {
    kind: SourceKind;
    /** Short label for display, e.g. "PR #52", "Pacing editor", "Claude". */
    label: string;
    /** PR number, commit, swarm run id… for linking and filtering. */
    ref?: string;
}

export interface QueueItem {
    /** Stable content hash: re-ingesting the same edit never makes a duplicate. */
    id: string;
    /** Manuscript path, e.g. ms/bait-and-switch/04-chapter-4/01-chapter-4.md */
    file: string;
    /** Chapter label for filtering and display. */
    chapter: string;
    anchor: Anchor;
    /** New text. `null` means a question or note with no text fix. */
    replacement: string | null;
    source: QueueSource;
    reason: string;
    decision: Decision;
    /** Text the author actually applied, when they edited before accepting. */
    appliedText?: string;
    created: string;
    decided?: string;
    /** Skipped items move to the back of the line; the count orders them. */
    skips: number;
}

export interface ItemView {
    item: QueueItem;
    status: Status;
    located: Located;
}

export interface QueueState {
    version: 1;
    items: QueueItem[];
    /** Per-source bookkeeping, e.g. last GitHub commit already turned into items. */
    cursors: Record<string, string>;
}

export function emptyQueue(): QueueState {
    return {version: 1, items: [], cursors: {}};
}

/** FNV-1a, 52-bit safe. Enough to dedupe items; not a security boundary. */
export function itemId(parts: string[]): string {
    let h1 = 0x811c9dc5, h2 = 0x01000193;
    for (const ch of parts.join('\u0000')) {
        const c = ch.codePointAt(0)!;
        h1 = Math.imul(h1 ^ c, 16777619) >>> 0;
        h2 = Math.imul(h2 ^ (c * 31), 2246822519) >>> 0;
    }
    return h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0');
}

export type NewItem = Omit<QueueItem, 'id' | 'decision' | 'created' | 'skips'>;

/** Adds items, skipping any already queued (same file, anchor and replacement). Returns how many were new. */
export function addItems(state: QueueState, incoming: NewItem[], now = new Date().toISOString()): number {
    const known = new Set(state.items.map(i => i.id));
    let added = 0;
    for (const n of incoming) {
        const id = itemId([n.file, n.anchor.before, n.anchor.target, n.anchor.after, n.replacement ?? '\u0001question', n.replacement === null ? n.reason : '']);
        if (known.has(id)) continue;
        known.add(id);
        state.items.push({...n, id, decision: 'pending', created: now, skips: 0});
        added++;
    }
    return added;
}

/** Computes each item's live status against the current file texts. */
export function views(state: QueueState, textOf: (file: string) => string | null): ItemView[] {
    const cache = new Map<string, string | null>();
    const read = (f: string) => { if (!cache.has(f)) cache.set(f, textOf(f)); return cache.get(f)!; };
    return state.items.map(item => {
        const text = read(item.file);
        const located: Located = text === null ? {kind: 'missing'} : locate(text, item.anchor, item.replacement);
        let status: Status = item.decision;
        if (item.decision === 'pending' && (located.kind === 'missing' || located.kind === 'ambiguous')) status = 'stale';
        return {item, status, located};
    });
}

export interface Filter {
    chapter?: string;
    source?: SourceKind;
    /** File to put first (the open chapter). Not a filter. */
    first?: string;
}

/** Items still to work through, in queue order: pending first, then stale, skipped ones last. */
export function worklist(all: ItemView[], filter: Filter = {}): ItemView[] {
    const rank = (v: ItemView) => (v.status === 'pending' ? 0 : 2) + (filter.first && v.item.file !== filter.first ? 1 : 0);
    return all
        .filter(v => v.status === 'pending' || v.status === 'stale')
        .filter(v => !filter.chapter || v.item.chapter === filter.chapter)
        .filter(v => !filter.source || v.item.source.kind === filter.source)
        .map((v, order) => ({v, order}))
        .sort((a, b) => rank(a.v) - rank(b.v) || a.v.item.skips - b.v.item.skips || a.order - b.order)
        .map(x => x.v);
}

export interface Counts { pending: number; stale: number; accepted: number; rejected: number }
export function counts(all: ItemView[]): Counts {
    const c: Counts = {pending: 0, stale: 0, accepted: 0, rejected: 0};
    for (const v of all) c[v.status]++;
    return c;
}

export interface TextChange { file: string; from: number; to: number; insert: string }

/**
 * Accepts an item. Returns the one text change to make, or null for an item that
 * needs no change (a question marked done, or an edit already in the text).
 * Throws when the item is stale: the caller must show it again, never guess.
 */
export function accept(view: ItemView, editedText?: string, now = new Date().toISOString()): TextChange | null {
    const {item, located} = view;
    if (item.decision !== 'pending') throw new Error('This edit was already decided.');
    const text = editedText ?? item.replacement;
    if (located.kind === 'applied') {
        if (editedText === undefined || editedText === item.replacement) { decide(item, 'accepted', now); return null; }
        decide(item, 'accepted', now, editedText);
        return {file: item.file, from: located.from, to: located.to, insert: editedText};
    }
    if (located.kind !== 'found') throw new Error('The text this edit targets has changed. Review it again.');
    decide(item, 'accepted', now, editedText);
    if (text === null) return null;
    return {file: item.file, from: located.from, to: located.to, insert: text};
}

/** Adds a question to the page as a CriticMarkup margin note on its passage. */
export function asNote(view: ItemView, now = new Date().toISOString()): TextChange {
    const {item, located} = view;
    if (located.kind !== 'found') throw new Error('The text this note points at has changed. Review it again.');
    decide(item, 'accepted', now);
    const note = `${item.source.label}: ${item.reason}`.replace(/<<|>>|\{|\}/g, '');
    const passage = item.anchor.target;
    return {file: item.file, from: located.from, to: located.to, insert: passage ? `{==${passage}==}{>>${note}<<}` : `{>>${note}<<}`};
}

export function reject(item: QueueItem, now = new Date().toISOString()) { decide(item, 'rejected', now); }

export function skip(item: QueueItem) { item.skips++; }

/** Undo a decision: back to pending. The text is not changed back automatically. */
export function reopen(item: QueueItem) { item.decision = 'pending'; delete item.decided; delete item.appliedText; }

function decide(item: QueueItem, d: Decision, now: string, applied?: string) {
    item.decision = d;
    item.decided = now;
    if (applied !== undefined && applied !== item.replacement) item.appliedText = applied;
}

/** Text with one change applied, for callers that work on plain strings. */
export function applyChange(text: string, c: TextChange): string {
    return text.slice(0, c.from) + c.insert + text.slice(c.to);
}

export function parseQueue(json: string | null): QueueState {
    if (!json) return emptyQueue();
    try {
        const v = JSON.parse(json);
        if (v?.version === 1 && Array.isArray(v.items)) return {version: 1, items: v.items, cursors: v.cursors ?? {}};
    } catch { /* fall through */ }
    return emptyQueue();
}
