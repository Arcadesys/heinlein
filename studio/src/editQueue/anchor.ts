// Content anchors for queued edits. An anchor is the exact text an edit targets
// plus a few words on either side. It never stores a line number or offset as
// truth: every lookup searches the current text again, so typing anywhere else
// in the chapter cannot move an edit onto the wrong words.

export interface Anchor {
    /** Exact text the edit replaces. Empty for a pure insertion. */
    target: string;
    /** Up to CONTEXT_CHARS of text just before the target, at creation time. */
    before: string;
    /** Up to CONTEXT_CHARS of text just after the target, at creation time. */
    after: string;
}

export type Located =
    | {kind: 'found'; from: number; to: number; exactContext: boolean}
    /** The edit's own text is already in place (accepted elsewhere, or merged twice). */
    | {kind: 'applied'; from: number; to: number}
    /** The target text is gone or changed. Only this makes an edit stale. */
    | {kind: 'missing'}
    /** The target appears several times and context cannot tell them apart. */
    | {kind: 'ambiguous'; count: number};

export const CONTEXT_CHARS = 60;

/** Builds an anchor for text[from, to) in its original document. Context stops at word edges. */
export function makeAnchor(text: string, from: number, to: number, context = CONTEXT_CHARS): Anchor {
    let start = Math.max(0, from - context);
    let end = Math.min(text.length, to + context);
    // Trim to word boundaries so context never starts or ends mid-word.
    if (start > 0) {
        const space = text.slice(start, from).search(/\s/);
        if (space >= 0) start += space + 1;
    }
    if (end < text.length) {
        const tail = text.slice(to, end);
        const space = Math.max(tail.lastIndexOf(' '), tail.lastIndexOf('\n'));
        if (space >= 0) end = to + space;
    }
    return {target: text.slice(from, to), before: text.slice(start, from), after: text.slice(to, end)};
}

function allIndexes(haystack: string, needle: string): number[] {
    const out: number[] = [];
    if (!needle) return out;
    for (let i = haystack.indexOf(needle); i >= 0; i = haystack.indexOf(needle, i + 1)) out.push(i);
    return out;
}

function commonSuffix(a: string, b: string): number {
    let n = 0;
    while (n < a.length && n < b.length && a[a.length - 1 - n] === b[b.length - 1 - n]) n++;
    return n;
}

function commonPrefix(a: string, b: string): number {
    let n = 0;
    while (n < a.length && n < b.length && a[n] === b[n]) n++;
    return n;
}

function words(s: string): string[] {
    return s.toLowerCase().match(/[\p{L}\p{N}']+/gu) ?? [];
}

/** Share of the context's words that still appear nearby, 0..1. Survives typing next to the edit. */
function wordOverlap(context: string, nearby: string): number {
    const want = words(context);
    if (!want.length) return 1;
    const have = new Set(words(nearby));
    return want.filter(w => have.has(w)).length / want.length;
}

/** How well the text around [from, to) matches the anchor's recorded context. */
export function contextScore(text: string, from: number, to: number, a: Anchor): {score: number; exact: boolean} {
    const windowBefore = text.slice(Math.max(0, from - a.before.length - 40), from);
    const windowAfter = text.slice(to, to + a.after.length + 40);
    const tightBefore = commonSuffix(windowBefore, a.before);
    const tightAfter = commonPrefix(windowAfter, a.after);
    const exact = tightBefore === a.before.length && tightAfter === a.after.length;
    const loose = wordOverlap(a.before, windowBefore) * a.before.length + wordOverlap(a.after, windowAfter) * a.after.length;
    return {score: tightBefore + tightAfter + loose, exact};
}

/** Text matching `needle` with any run of whitespace allowed to differ (rewrapped lines). */
function looseIndexes(haystack: string, needle: string): {from: number; to: number}[] {
    const parts = needle.trim().split(/\s+/).filter(Boolean).map(p => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    if (!parts.length) return [];
    const re = new RegExp(parts.join('\\s+'), 'g');
    const out: {from: number; to: number}[] = [];
    for (const m of haystack.matchAll(re)) out.push({from: m.index!, to: m.index! + m[0].length});
    return out;
}

function pick(text: string, candidates: {from: number; to: number}[], a: Anchor): Located {
    if (!candidates.length) return {kind: 'missing'};
    const scored = candidates.map(c => ({...c, ...contextScore(text, c.from, c.to, a)})).sort((x, y) => y.score - x.score);
    const [best, next] = scored;
    if (scored.length === 1) return {kind: 'found', from: best.from, to: best.to, exactContext: best.exact};
    // Several copies of the same words: context must clearly prefer one.
    const contextSize = a.before.length + a.after.length;
    const margin = Math.max(4, contextSize * 0.15);
    if (contextSize > 0 && best.score - next.score >= margin) return {kind: 'found', from: best.from, to: best.to, exactContext: best.exact};
    return {kind: 'ambiguous', count: scored.length};
}

/**
 * Finds the anchor in the current text.
 * - Target present (exactly, or with only whitespace changes): found, even if the
 *   words around it were edited.
 * - Replacement already present in the same context: applied.
 * - Otherwise: missing (the edit is stale).
 */
export function locate(text: string, a: Anchor, replacement: string | null): Located {
    // A chapter-level note (no passage): always found, at the top.
    if (!a.target && !a.before && !a.after) return {kind: 'found', from: 0, to: 0, exactContext: true};
    if (a.target === '') {
        // Pure insertion: the seam between before and after must still exist.
        if (replacement) {
            const done = allIndexes(text, a.before.slice(-24) + replacement + a.after.slice(0, 24));
            if (done.length === 1) {
                const at = done[0] + Math.min(24, a.before.length);
                return {kind: 'applied', from: at, to: at + replacement.length};
            }
        }
        // The insertion point is the seam between before and after. Either side may
        // have been edited (by the author or by a neighbouring accepted edit), so
        // look for each side on its own and let the context score decide.
        const seamBefore = a.before.slice(-40), seamAfter = a.after.slice(0, 40);
        const joined = allIndexes(text, seamBefore + seamAfter).map(i => i + seamBefore.length);
        const points = joined.length ? joined : [
            ...allIndexes(text, seamBefore).map(i => i + seamBefore.length),
            ...allIndexes(text, seamAfter),
        ];
        return pick(text, [...new Set(points)].map(p => ({from: p, to: p})), a);
    }
    const exact = allIndexes(text, a.target).map(i => ({from: i, to: i + a.target.length}));
    const found = pick(text, exact.length ? exact : looseIndexes(text, a.target), a);
    if (found.kind !== 'missing') return found;
    if (replacement !== null) {
        // The edit may already be in the text. Require context so a common phrase is not mistaken for it.
        const copies = replacement === ''
            ? allIndexes(text, a.before.slice(-30) + a.after.slice(0, 30)).map(i => ({from: i + Math.min(30, a.before.length), to: i + Math.min(30, a.before.length)}))
            : allIndexes(text, replacement).map(i => ({from: i, to: i + replacement.length}));
        const confirmed = copies.filter(c => contextScore(text, c.from, c.to, a).score >= Math.min(20, (a.before.length + a.after.length) * 0.5));
        if (confirmed.length === 1) return {kind: 'applied', from: confirmed[0].from, to: confirmed[0].to};
    }
    return {kind: 'missing'};
}
