// Background sync: merged pull requests on the target branch become queue items
// without a manual pull. The native side only fetches and lists commits; this
// module turns each commit's file changes into anchored items and saves them,
// moving the cursor only after the items are stored.
import {addItems, parseQueue, type NewItem, type QueueState} from './model';
import {itemsFromChange} from './ingestDiff';

export interface QueueCommitFile { path: string; before: string; after: string }
export interface QueueCommit { commit: string; summary: string; pullRequest: number | null; files: QueueCommitFile[]; skipped: string[] }
export interface QueueCheck { branch: string; head: string; seen: string; commits: QueueCommit[] }

export interface SyncHost {
    check(): Promise<QueueCheck>;
    load(): Promise<unknown>;
    save(state: QueueState, seen: string | null): Promise<void>;
    /** Chapter label for a manuscript path. */
    chapterOf(path: string): string;
}

/** Items for one fetched commit. Changes that cannot be anchored become whole-book notes, never dropped. */
export function itemsFromCommit(c: QueueCommit, branch: string, chapterOf: (path: string) => string): NewItem[] {
    const label = c.pullRequest ? `PR #${c.pullRequest}` : `Commit ${c.commit.slice(0, 7)}`;
    const source = {kind: 'github' as const, label, ref: c.pullRequest ? String(c.pullRequest) : c.commit};
    const reason = `${c.summary} (merged into ${branch})`;
    const out: NewItem[] = [];
    for (const f of c.files) out.push(...itemsFromChange({file: f.path, chapter: chapterOf(f.path), before: f.before, after: f.after}, source, reason));
    for (const note of c.skipped)
        out.push({file: 'ms/manuscript.json', chapter: 'Whole book', anchor: {target: '', before: '', after: ''}, replacement: null, source,
            reason: `${note} This cannot be queued as small edits. Use Review incoming changes for it.`});
    return out;
}

export interface SyncResult { added: number; head: string; commits: number }

/** One check: fetch, ingest, save. Safe to call repeatedly; duplicate items are skipped. */
export async function syncOnce(host: SyncHost, current: QueueState | null): Promise<{state: QueueState; result: SyncResult}> {
    const state = current ?? parseQueue(JSON.stringify((await host.load()) ?? null));
    const check = await host.check();
    let added = 0;
    for (const c of check.commits) added += addItems(state, itemsFromCommit(c, check.branch, host.chapterOf));
    state.cursors[check.branch] = check.head;
    if (check.commits.length || added) await host.save(state, check.head);
    return {state, result: {added, head: check.head, commits: check.commits.length}};
}
