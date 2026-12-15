import {describe, expect, it} from 'vitest';
import {locate, makeAnchor} from './anchor';
import {accept, addItems, applyChange, asNote, counts, emptyQueue, reject, skip, views, worklist, type QueueState} from './model';
import {itemsFromChange, parseUnifiedDiff, textChanges} from './ingestDiff';
import {itemsFromFindings, matchChapter, parseEditorJson, parseSwarmMarkdown} from './ingestSwarm';

const CHAPTER = [
    '# Chapter 4',
    'Mara was walking out of the corner store with a lemon ice in hand. The heat had made the sidewalk soft.',
    'Seeing her brought a smile to Theo\'s face. He had halfway expected to find the twins in the parking lot.',
    'What happened instead was much, much worse.',
    'Their eyes met. Theo waved. "Hey!" he yelled, a little bounce in his step. "What\'s up?"',
    'Mara shuffled her feet. "It isn\'t you, Theo," she said with great difficulty. "It\'s my mom."',
    'Theo let out the breath he had been holding.',
].join('\n\n') + '\n';

const EDITED = CHAPTER
    .replace('What happened instead was much, much worse.\n\n', '')
    .replace(' she said with great difficulty.', ' she said.')
    .replace('Theo let out the breath he had been holding.', 'Theo breathed out.');

const PR = {kind: 'github' as const, label: 'PR #52', ref: '52'};

function queueFrom(before: string, after: string): QueueState {
    const q = emptyQueue();
    addItems(q, itemsFromChange({file: 'ch4.md', chapter: 'Chapter 4', before, after}, PR, 'Swarm edits'));
    return q;
}

describe('content anchors', () => {
    it('finds the target again after typing elsewhere', () => {
        const at = CHAPTER.indexOf('great difficulty');
        const a = makeAnchor(CHAPTER, at, at + 'great difficulty'.length);
        const typed = 'A new opening line.\n\n' + CHAPTER.replace('lemon ice', 'cherry ice cone');
        const found = locate(typed, a, 'ease');
        expect(found.kind).toBe('found');
        if (found.kind === 'found') expect(typed.slice(found.from, found.to)).toBe('great difficulty');
    });

    it('survives typing right next to the target', () => {
        const at = CHAPTER.indexOf('great difficulty');
        const a = makeAnchor(CHAPTER, at, at + 'great difficulty'.length);
        const typed = CHAPTER.replace('she said with great difficulty.', 'she said, voice cracking, with great difficulty and a sigh.');
        expect(locate(typed, a, 'ease').kind).toBe('found');
    });

    it('goes missing only when the target text itself changes', () => {
        const at = CHAPTER.indexOf('great difficulty');
        const a = makeAnchor(CHAPTER, at, at + 'great difficulty'.length);
        expect(locate(CHAPTER.replace('great difficulty', 'great trouble'), a, 'ease').kind).toBe('missing');
    });

    it('uses context to choose between repeated words', () => {
        const text = 'He said no. She waited by the door.\n\nLater he said no. She left.';
        const second = text.lastIndexOf('said no');
        const a = makeAnchor(text, second, second + 'said no'.length);
        const found = locate('Intro.\n\n' + text, a, 'nodded');
        expect(found).toMatchObject({kind: 'found', from: 'Intro.\n\n'.length + second});
    });

    it('tolerates rewrapped whitespace inside the target', () => {
        const at = CHAPTER.indexOf('a little bounce in his step');
        const a = makeAnchor(CHAPTER, at, at + 'a little bounce in his step'.length);
        expect(locate(CHAPTER.replace('a little bounce in his step', 'a little\nbounce in his  step'), a, '').kind).toBe('found');
    });

    it('reports an edit that is already in the text as applied', () => {
        const at = CHAPTER.indexOf('let out the breath he had been holding');
        const a = makeAnchor(CHAPTER, at, at + 'let out the breath he had been holding'.length);
        expect(locate(CHAPTER.replace('let out the breath he had been holding', 'breathed out'), a, 'breathed out').kind).toBe('applied');
    });
});

describe('PR diffs become small items', () => {
    it('splits a chapter change into word-level edits', () => {
        const changes = textChanges(CHAPTER, EDITED);
        expect(changes.map(c => [CHAPTER.slice(c.from, c.to), c.insert])).toEqual([
            ['What happened instead was much, much worse.\n\n', ''],
            [' with great difficulty', ''],
            ['let out the breath he had been holding', 'breathed out'],
        ]);
    });

    it('accepting every item reproduces the merged text', () => {
        let text = CHAPTER;
        const q = queueFrom(CHAPTER, EDITED);
        for (;;) {
            const next = worklist(views(q, () => text))[0];
            if (!next) break;
            const change = accept(next);
            if (change) text = applyChange(text, change);
        }
        expect(text).toBe(EDITED);
    });

    it('keeps pending edits valid while the author types elsewhere', () => {
        const q = queueFrom(CHAPTER, EDITED);
        const typed = CHAPTER.replace('The heat had made the sidewalk soft.', 'The heat had turned the sidewalk to taffy, and her sandals stuck.');
        expect(counts(views(q, () => typed))).toMatchObject({pending: 3, stale: 0});
    });

    it('marks only the item whose words changed as stale, and keeps it', () => {
        const q = queueFrom(CHAPTER, EDITED);
        const typed = CHAPTER.replace('great difficulty', 'real difficulty');
        const all = views(q, () => typed);
        expect(counts(all)).toMatchObject({pending: 2, stale: 1});
        const list = worklist(all);
        expect(list).toHaveLength(3);
        expect(list[2].status).toBe('stale');
        expect(() => accept(list[2])).toThrow(/changed/);
    });

    it('does not duplicate items when the same PR is ingested twice', () => {
        const q = queueFrom(CHAPTER, EDITED);
        expect(addItems(q, itemsFromChange({file: 'ch4.md', chapter: 'Chapter 4', before: CHAPTER, after: EDITED}, PR, 'Swarm edits'))).toBe(0);
    });

    it('parses a GitHub unified diff into per-hunk snippets', () => {
        const diff = [
            'diff --git a/ms/ch4.md b/ms/ch4.md', 'index 1..2 100644', '--- a/ms/ch4.md', '+++ b/ms/ch4.md',
            '@@ -4,8 +4,6 @@ Mara was walking', ' ', ' Seeing her brought a smile.', ' ', '-What happened instead was much, much worse.', '-', ' Their eyes met.',
        ].join('\n');
        const [hunk] = parseUnifiedDiff(diff);
        expect(hunk.file).toBe('ms/ch4.md');
        expect(textChanges(hunk.before, hunk.after).map(c => hunk.before.slice(c.from, c.to))).toEqual(['What happened instead was much, much worse.\n\n']);
    });

    it('adds new paragraphs before the next unchanged one', () => {
        const after = CHAPTER.replace('Their eyes met.', 'A bus went by.\n\nTheir eyes met.');
        let text = CHAPTER;
        const q = queueFrom(CHAPTER, after);
        const [v] = worklist(views(q, () => text));
        text = applyChange(text, accept(v)!);
        expect(text).toBe(after);
    });
});

describe('decisions', () => {
    it('reject, skip and edit-then-accept', () => {
        let text = CHAPTER;
        const q = queueFrom(CHAPTER, EDITED);
        let list = worklist(views(q, () => text));
        skip(list[0].item);
        list = worklist(views(q, () => text));
        expect(list[2].item.id).toBe(q.items[0].id); // skipped item moved to the back
        reject(list[0].item);
        list = worklist(views(q, () => text));
        const change = accept(list[0], 'Theo exhaled');
        text = applyChange(text, change!);
        expect(text).toContain('Theo exhaled.');
        expect(q.items.find(i => i.appliedText)).toBeTruthy();
        expect(counts(views(q, () => text))).toMatchObject({pending: 1, rejected: 1, accepted: 1});
    });

    it('filters by chapter and source', () => {
        const q = queueFrom(CHAPTER, EDITED);
        addItems(q, itemsFromFindings({file: 'ch5.md', chapter: 'Chapter 5', text: CHAPTER}, [{issue: 'Is Mara older here?'}], 'run1'));
        const all = views(q, () => CHAPTER);
        expect(worklist(all, {chapter: 'Chapter 5'})).toHaveLength(1);
        expect(worklist(all, {source: 'github'})).toHaveLength(3);
        expect(worklist(all, {source: 'swarm', chapter: 'Chapter 4'})).toHaveLength(0);
    });
});

describe('swarm ingest', () => {
    const ch = {file: 'ch4.md', chapter: 'Chapter 4', text: CHAPTER};

    it('turns editor JSON into edits and questions', () => {
        const {editor, findings} = parseEditorJson('```json\n' + JSON.stringify({editorId: 'pacing', findings: [
            {evidence: 'What happened instead was much, much worse.', issue: 'Telegraphs the turn.', original: 'What happened instead was much, much worse.\n\n', replacement: ''},
            {evidence: 'He had halfway expected to find the twins', issue: 'Who are the twins? First mention.'},
        ]}) + '\n```');
        expect(editor).toBe('pacing');
        const items = itemsFromFindings(ch, findings, 'run1');
        expect(items[0]).toMatchObject({replacement: '', reason: 'Telegraphs the turn.', source: {kind: 'swarm', label: 'pacing'}});
        expect(items[1]).toMatchObject({replacement: null, anchor: {target: 'He had halfway expected to find the twins'}});
    });

    it('keeps an edit whose original cannot be found as a question', () => {
        const items = itemsFromFindings(ch, [{issue: 'Cut this', original: 'not in the text', replacement: ''}], 'run1');
        expect(items[0].replacement).toBeNull();
        expect(items[0].reason).toMatch(/not found/);
    });

    it('parses a Markdown export and adds a question as a margin note', () => {
        const md = [
            '# Bait editor swarm', '', '## Chapter 4', '',
            '1. Issue: Who are the twins? First mention.', '   Evidence: "He had halfway expected to find the twins"', '   Editor: Contextual', '',
            '2. Issue: Cut the telegraphing line.', '   Original: "What happened instead was much, much worse."', '   Replacement: ""', '   Editor: Pacing', '',
            '## Chapter 9', '- The timeline here contradicts chapter 2.',
        ].join('\n');
        const parsed = parseSwarmMarkdown(md);
        expect([...parsed.keys()]).toEqual(['Chapter 4', 'Chapter 9']);
        const findings = parsed.get('Chapter 4')!;
        expect(findings).toHaveLength(2);
        expect(findings[1]).toMatchObject({original: 'What happened instead was much, much worse.', replacement: '', editor: 'Pacing'});
        expect(matchChapter('ch 4', [ch])).toBe(ch);
        const q = emptyQueue();
        addItems(q, itemsFromFindings(ch, findings, 'run1'));
        const [question] = worklist(views(q, () => CHAPTER));
        const note = asNote(question);
        expect(applyChange(CHAPTER, note)).toContain('{==He had halfway expected to find the twins==}{>>Contextual: Who are the twins? First mention.<<}');
    });

    it('chapter-level questions are always reachable', () => {
        const items = itemsFromFindings(ch, [{issue: 'The timeline here contradicts chapter 2.'}], 'run1');
        const q = emptyQueue();
        addItems(q, items);
        expect(worklist(views(q, () => CHAPTER))[0].status).toBe('pending');
    });
});

describe('background sync', async () => {
    const {syncOnce} = await import('./sync');
    it('turns new merged PRs into items and moves the cursor only after saving', async () => {
        const saves: {items: number; seen: string | null}[] = [];
        const commits = [{commit: 'a'.repeat(40), summary: 'Merge pull request #52 from x', pullRequest: 52, files: [{path: 'ch4.md', before: CHAPTER, after: EDITED}], skipped: ['New file: ms/x.md']}];
        const host = {
            check: async () => ({branch: 'main', head: 'b'.repeat(40), seen: 'c'.repeat(40), commits}),
            load: async () => null,
            save: async (s: QueueState, seen: string | null) => { saves.push({items: s.items.length, seen}); },
            chapterOf: () => 'Chapter 4',
        };
        const first = await syncOnce(host, null);
        expect(first.result.added).toBe(4);
        expect(saves).toEqual([{items: 4, seen: 'b'.repeat(40)}]);
        expect(first.state.items[0].source).toMatchObject({kind: 'github', label: 'PR #52'});
        expect(first.state.items[3]).toMatchObject({replacement: null, chapter: 'Whole book'});
        const again = await syncOnce(host, first.state);
        expect(again.result.added).toBe(0);
    });
});
