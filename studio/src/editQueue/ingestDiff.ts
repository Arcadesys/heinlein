// Turns a change to a manuscript file (a merged PR, a commit, a whole-scene
// proposal) into small queue items instead of one whole-file overwrite.
// Paragraphs are compared first; changed paragraphs are then compared word by
// word, so each item targets only the words that actually changed.
import {makeAnchor} from './anchor';
import type {NewItem, QueueSource} from './model';

interface Span { from: number; to: number }

/** Paragraphs with their offsets. Each span includes its trailing blank-line separator. */
function paragraphs(text: string): (Span & {body: string})[] {
    const out: (Span & {body: string})[] = [];
    const re = /[^\n]+(?:\n(?!\s*\n)[^\n]*)*/g; // runs of non-blank lines
    let m: RegExpExecArray | null;
    while ((m = re.exec(text))) {
        const end = m.index + m[0].length;
        const sep = /^\s*/.exec(text.slice(end))![0];
        out.push({from: m.index, to: end + sep.length, body: m[0]});
    }
    return out;
}

type Op = {kind: 'same' | 'del' | 'ins'; a?: number; b?: number};

/** Classic LCS diff. Inputs are kept small by the callers (paragraphs, then words). */
function lcs<T>(a: T[], b: T[], eq: (x: T, y: T) => boolean): Op[] {
    const n = a.length, m = b.length;
    const dp = Array.from({length: n + 1}, () => new Uint32Array(m + 1));
    for (let i = n - 1; i >= 0; i--)
        for (let j = m - 1; j >= 0; j--)
            dp[i][j] = eq(a[i], b[j]) ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    const ops: Op[] = [];
    let i = 0, j = 0;
    while (i < n || j < m) {
        if (i < n && j < m && eq(a[i], b[j])) { ops.push({kind: 'same', a: i++, b: j++}); }
        else if (j < m && (i >= n || dp[i][j + 1] >= dp[i + 1][j])) ops.push({kind: 'ins', b: j++});
        else ops.push({kind: 'del', a: i++});
    }
    return ops;
}

const MAX_WORD_DIFF = 3000; // tokens per side; larger blocks become one item

function tokens(s: string): string[] {
    return s.match(/\s+|[\p{L}\p{N}'’]+|[^\s\p{L}\p{N}'’]/gu) ?? [];
}

interface Change { from: number; to: number; insert: string }

/** Word-level changes between two short texts, offsets relative to `a`. Near changes are merged. */
function wordChanges(a: string, b: string): Change[] {
    const ta = tokens(a), tb = tokens(b);
    if (ta.length > MAX_WORD_DIFF || tb.length > MAX_WORD_DIFF) return [{from: 0, to: a.length, insert: b}];
    const offA: number[] = [0], offB: number[] = [0];
    ta.forEach(t => offA.push(offA[offA.length - 1] + t.length));
    tb.forEach(t => offB.push(offB[offB.length - 1] + t.length));
    const ops = lcs(ta, tb, (x, y) => x === y);
    // Collapse runs of non-same ops into changes, remembering token ranges.
    const raw: {a0: number; a1: number; b0: number; b1: number}[] = [];
    let ai = 0, bi = 0, cur: {a0: number; a1: number; b0: number; b1: number} | null = null;
    for (const op of ops) {
        if (op.kind === 'same') { if (cur) { raw.push(cur); cur = null; } ai++; bi++; continue; }
        cur ??= {a0: ai, a1: ai, b0: bi, b1: bi};
        if (op.kind === 'del') cur.a1 = ++ai; else cur.b1 = ++bi;
    }
    if (cur) raw.push(cur);
    // Merge changes separated by fewer than three words: one readable edit, not confetti.
    const merged: typeof raw = [];
    for (const r of raw) {
        const last = merged[merged.length - 1];
        if (last && ta.slice(last.a1, r.a0).filter(t => /[\p{L}\p{N}]/u.test(t)).length < 3) {
            last.a1 = r.a1; last.b1 = r.b1;
        } else merged.push({...r});
    }
    return merged.map(r => ({from: offA[r.a0], to: offA[r.a1], insert: b.slice(offB[r.b0], offB[r.b1])}));
}

/** All changes from `before` to `after`, as offsets into `before`. */
export function textChanges(before: string, after: string): Change[] {
    const pa = paragraphs(before), pb = paragraphs(after);
    const ops = lcs(pa, pb, (x, y) => x.body === y.body);
    const out: Change[] = [];
    let i = 0;
    while (i < ops.length) {
        if (ops[i].kind === 'same') { i++; continue; }
        const dels: number[] = [], inss: number[] = [];
        while (i < ops.length && ops[i].kind !== 'same') {
            if (ops[i].kind === 'del') dels.push(ops[i].a!); else inss.push(ops[i].b!);
            i++;
        }
        if (dels.length && dels.length === inss.length) {
            // Edited paragraphs: pair them in order and diff word by word.
            dels.forEach((d, k) => {
                const p = pa[d], q = pb[inss[k]];
                for (const c of wordChanges(p.body, q.body)) out.push({from: p.from + c.from, to: p.from + c.to, insert: c.insert});
            });
        } else if (dels.length && !inss.length) {
            // Whole paragraphs removed, with their separator.
            out.push({from: pa[dels[0]].from, to: pa[dels[dels.length - 1]].to, insert: ''});
        } else if (!dels.length) {
            // New paragraphs: insert before the next unchanged paragraph (or at the end).
            const nextSame = ops.slice(i).find(o => o.kind === 'same');
            const at = nextSame ? pa[nextSame.a!].from : before.length;
            const text = inss.map(k => after.slice(pb[k].from, pb[k].to)).join('');
            const needsBreak = !nextSame && before.length > 0 && !/\n\s*\n\s*$/.test(before);
            out.push({from: at, to: at, insert: (needsBreak ? '\n\n' : '') + text});
        } else {
            // Paragraphs split or joined: diff the whole block by words.
            const from = pa[dels[0]].from, to = pa[dels[dels.length - 1]].to;
            const bFrom = pb[inss[0]].from, bTo = pb[inss[inss.length - 1]].to;
            for (const c of wordChanges(before.slice(from, to), after.slice(bFrom, bTo))) out.push({from: from + c.from, to: from + c.to, insert: c.insert});
        }
    }
    return out;
}

export interface FileChangeInput {
    file: string;
    chapter: string;
    before: string;
    after: string;
}

/** Queue items for one file's change. */
export function itemsFromChange(input: FileChangeInput, source: QueueSource, reason: string): NewItem[] {
    return textChanges(input.before, input.after).map(c => ({
        file: input.file,
        chapter: input.chapter,
        anchor: makeAnchor(input.before, c.from, c.to),
        replacement: c.insert,
        source,
        reason: describe(input.before.slice(c.from, c.to), c.insert, reason),
    }));
}

function describe(target: string, insert: string, reason: string): string {
    const kind = !insert.trim() ? 'Cut' : !target.trim() ? 'Addition' : 'Change';
    return reason ? `${kind}. ${reason}` : kind;
}

/**
 * Unified diff (as GitHub serves a PR) to per-hunk before/after snippets.
 * Snippets carry the hunk's context lines, which become the anchors' context.
 */
export function parseUnifiedDiff(diff: string): {file: string; before: string; after: string}[] {
    const out: {file: string; before: string; after: string}[] = [];
    let file = '';
    let before: string[] | null = null, after: string[] = [];
    const flush = () => { if (before && file) out.push({file, before: before.join('\n'), after: after.join('\n')}); before = null; after = []; };
    for (const line of diff.split('\n')) {
        if (line.startsWith('diff --git ')) { flush(); file = ''; continue; }
        if (line.startsWith('+++ ')) { file = line.slice(4).replace(/^b\//, '').trim(); if (file === '/dev/null') file = ''; continue; }
        if (line.startsWith('--- ') && before === null) continue;
        if (line.startsWith('@@')) { flush(); before = []; after = []; continue; }
        if (before === null) continue;
        if (line.startsWith('\\')) continue; // "\ No newline at end of file"
        const tag = line[0], body = line.slice(1);
        if (tag === ' ' || line === '') { before.push(body); after.push(body); }
        else if (tag === '-') before.push(body);
        else if (tag === '+') after.push(body);
    }
    flush();
    return out;
}
