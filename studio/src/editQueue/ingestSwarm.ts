// Turns editor swarm results into queue items.
// Two inputs are accepted:
//  1. The JSON each swarm editor returns (local-mcp FINDING_FORMAT):
//     {editorId, findings: [{evidence, issue, original?, replacement?}]}
//  2. A Markdown export (bait-editor-swarm-*.md), described in
//     docs/architecture/edit-queue.md. Each finding is a list item under a
//     "## <chapter>" heading with labelled lines.
// Findings with no replacement become questions: queue items with no text fix.
import {Anchor, makeAnchor} from './anchor';
import type {NewItem, QueueSource} from './model';

export interface SwarmFinding {
    evidence?: string;
    issue?: string;
    original?: string;
    replacement?: string;
    editor?: string;
}

export interface SwarmChapter {
    file: string;
    chapter: string;
    text: string;
}

const CHAPTER_LEVEL: Anchor = {target: '', before: '', after: ''};

function anchorFor(text: string, quote: string | undefined): Anchor | null {
    if (!quote) return null;
    const q = quote.trim().replace(/^["“]|["”]$/g, '');
    if (!q) return null;
    const at = text.indexOf(q);
    if (at < 0 || text.indexOf(q, at + 1) >= 0) return null; // missing or not unique
    return makeAnchor(text, at, at + q.length);
}

/** Queue items for one chapter's findings. Unlocatable edits fall back to questions so nothing is lost. */
export function itemsFromFindings(ch: SwarmChapter, findings: SwarmFinding[], run: string, fallbackEditor = 'Editor swarm'): NewItem[] {
    const out: NewItem[] = [];
    for (const f of findings) {
        const editor = f.editor?.trim() || fallbackEditor;
        const source: QueueSource = {kind: 'swarm', label: editor, ref: run};
        const issue = (f.issue ?? '').trim();
        const edit = f.original !== undefined && f.replacement !== undefined ? anchorFor(ch.text, f.original) : null;
        if (edit) {
            out.push({file: ch.file, chapter: ch.chapter, anchor: edit, replacement: f.replacement!, source, reason: issue || 'Suggested edit'});
            continue;
        }
        const quoted = anchorFor(ch.text, f.evidence) ?? anchorFor(ch.text, f.original) ?? CHAPTER_LEVEL;
        let reason = issue || 'Question from the editor swarm';
        if (f.original !== undefined && f.replacement !== undefined)
            reason += ` (Suggested: "${f.original.trim()}" → "${f.replacement.trim()}", but that text was not found exactly once.)`;
        out.push({file: ch.file, chapter: ch.chapter, anchor: quoted, replacement: null, source, reason});
    }
    return out;
}

/** Parses one editor's JSON answer. Tolerates a Markdown code fence around it. */
export function parseEditorJson(json: string): {editor: string; findings: SwarmFinding[]} {
    const body = json.trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
    const v = JSON.parse(body);
    const editor = typeof v.editorId === 'string' ? v.editorId : 'Editor swarm';
    const findings = Array.isArray(v.findings) ? v.findings.filter((f: unknown) => f && typeof f === 'object') : [];
    return {editor, findings: findings.map((f: Record<string, unknown>) => ({
        evidence: str(f.evidence), issue: str(f.issue), original: str(f.original), replacement: str(f.replacement), editor,
    }))};
}

function str(v: unknown): string | undefined { return typeof v === 'string' ? v : undefined; }

const FIELD = /^\s*(?:[-*]\s+)?\**(evidence|quote|passage|issue|note|question|why|original|before|replacement|after|fix|editor|editors)\**\s*:\s*(.*)$/i;
const KEY: Record<string, keyof SwarmFinding> = {
    evidence: 'evidence', quote: 'evidence', passage: 'evidence',
    issue: 'issue', note: 'issue', question: 'issue', why: 'issue',
    original: 'original', before: 'original',
    replacement: 'replacement', after: 'replacement', fix: 'replacement',
    editor: 'editor', editors: 'editor',
};

function unquote(s: string): string {
    const t = s.trim();
    const m = /^(?:["“](.*)["”]|`(.*)`)$/s.exec(t);
    return m ? (m[1] ?? m[2]) : t;
}

/**
 * Parses a Markdown swarm export into findings per chapter heading.
 * A finding starts at a top-level list item ("- ", "* " or "12. ") and its
 * labelled lines follow (Evidence:, Issue:, Original:, Replacement:, Editor:).
 * An item with no labels is treated as a plain question.
 */
export function parseSwarmMarkdown(md: string): Map<string, SwarmFinding[]> {
    const out = new Map<string, SwarmFinding[]>();
    let chapter = '';
    let current: SwarmFinding | null = null;
    let lastKey: keyof SwarmFinding | null = null;
    const push = () => {
        if (current && (current.issue || current.evidence || current.original)) {
            if (!out.has(chapter)) out.set(chapter, []);
            out.get(chapter)!.push(current);
        }
        current = null; lastKey = null;
    };
    for (const raw of md.split('\n')) {
        const line = raw.replace(/\s+$/, '');
        const heading = /^#{2,3}\s+(.+)$/.exec(line);
        if (heading) { push(); chapter = heading[1].trim(); continue; }
        const item = /^(?:[-*]|\d+[.)])\s+(.*)$/.exec(line);
        if (item) {
            // A top-level bullet starts a new finding, except a labelled bullet that
            // fills a field the current finding does not have yet ("- Original: …").
            const inner = FIELD.exec(item[1]);
            const key = inner ? KEY[inner[1].toLowerCase()] : null;
            const continues = current && key && current[key] === undefined && (/^\s/.test(line) || key !== 'evidence');
            if (!continues) { push(); current = {}; }
            if (key) { lastKey = key; current![key] = unquote(inner![2]); }
            else { lastKey = 'issue'; current!.issue = item[1].trim(); }
            continue;
        }
        const field = FIELD.exec(line);
        if (!current) continue;
        if (field) { lastKey = KEY[field[1].toLowerCase()]; current[lastKey] = unquote(field[2]); continue; }
        const quote = /^\s*>\s?(.*)$/.exec(line);
        if (quote && !current.evidence) { current.evidence = unquote(quote[1]); lastKey = 'evidence'; continue; }
        if (line.trim() && lastKey) current[lastKey] = unquote(`${current[lastKey] ?? ''} ${line.trim()}`);
        else if (!line.trim()) lastKey = null;
    }
    push();
    return out;
}

/** Matches a swarm export heading ("Chapter 4", "ch 4", "04-chapter-4") to a chapter. */
export function matchChapter(heading: string, chapters: SwarmChapter[]): SwarmChapter | undefined {
    const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    const h = norm(heading);
    const exact = chapters.find(c => norm(c.chapter) === h || c.file === heading.trim());
    if (exact) return exact;
    const num = /(?:chapter|ch)\s*0*(\d+)/.exec(h)?.[1];
    return num ? chapters.find(c => new RegExp(`(?:chapter|ch) 0*${num}$`).test(norm(c.chapter))) : undefined;
}
