// Studio wiring for the persistent edit queue: a dialog with the review panel,
// plus a quiet background check for merged pull requests on GitHub projects.
// Edits are applied only to the open chapter, through the editor, so they are
// ordinary undoable typing that the author saves like any other change.
import type {LocalCore, RepositorySession} from '../localCore';
import {requestGitHub} from '../githubRequests';
import {createEditQueuePanel, type EditQueueHost} from './panel';
import {parseQueue, type QueueState, type TextChange} from './model';
import {syncOnce, type QueueCheck} from './sync';
import './editQueue.css';

export interface StudioQueueHooks {
    root: HTMLElement;
    respond?: EditQueueHost['respond'];
    session(): RepositorySession | null;
    openPath(): string | null;
    /** Live editor text of the open chapter (unsaved typing included). */
    liveText(): string | null;
    apply(change: TextChange): void;
    readSaved(path: string): Promise<string | null>;
    chapterOf(path: string): string;
    showDocument(path: string): Promise<void>;
    reveal(from: number, to: number): void;
    /** Short status line in the app, e.g. "3 new edits from PR #55". */
    report(message: string): void;
    /** Shows or hides the entry point when a GitHub project opens or closes. */
    availability?(available: boolean): void;
}

export const CHECK_EVERY_MS = 10 * 60 * 1000;

export function createStudioEditQueue(core: LocalCore, hooks: StudioQueueHooks) {
    let state: QueueState | null = null;
    let stateFor: string | null = null;
    let dialog: HTMLDialogElement | null = null;
    let panel: ReturnType<typeof createEditQueuePanel> | null = null;
    let lastChecked: Date | null = null;
    let checking: Promise<void> | null = null;
    const saved = new Map<string, string | null>();
    const supported = () => Boolean(core.githubRequest && hooks.session()?.githubWorkspaceId);
    const request = <T>(r: Parameters<typeof requestGitHub>[1]) => requestGitHub<T>(core, r);

    async function load(): Promise<QueueState | null> {
        const s = hooks.session();
        if (!s || !supported()) return null;
        if (state && stateFor === s.id) return state;
        state = parseQueue(JSON.stringify(await request<unknown>({action: 'queueLoad', repositoryId: s.id})));
        stateFor = s.id;
        return state;
    }

    async function save(next: QueueState, seen: string | null = null) {
        const s = hooks.session();
        if (!s || stateFor !== s.id) return;
        await request({action: 'queueSave', repositoryId: s.id, queue: next, seen});
    }

    /** Background check. Never throws: offline or busy just means "try again later". */
    function check(): Promise<void> {
        if (checking) return checking;
        checking = (async () => {
            const s = hooks.session();
            if (!s || !supported()) return;
            try {
                const current = await load();
                const {state: next, result} = await syncOnce({
                    check: () => request<QueueCheck>({action: 'queueCheck', repositoryId: s.id}),
                    load: async () => current,
                    save: (q, seen) => save(q, seen),
                    chapterOf: hooks.chapterOf,
                }, current);
                if (hooks.session()?.id !== s.id) return;
                state = next;
                lastChecked = new Date();
                if (result.added) hooks.report(`${result.added} new ${result.added === 1 ? 'edit' : 'edits'} from GitHub in the edit queue.`);
                await refresh();
            } catch { /* offline, signed out or another GitHub action running: next check retries */ }
        })().finally(() => { checking = null; });
        return checking;
    }

    async function preload(q: QueueState) {
        saved.clear();
        const files = new Set(q.items.filter(i => i.decision === 'pending').map(i => i.file));
        for (const f of files) if (f !== hooks.openPath()) saved.set(f, await hooks.readSaved(f).catch(() => null));
    }

    function textOf(file: string) {
        return file === hooks.openPath() ? hooks.liveText() : saved.get(file) ?? null;
    }

    async function refresh() {
        if (!dialog?.open || !state) return;
        await preload(state);
        panel?.refresh();
        updateChecked();
    }

    function updateChecked() {
        const note = dialog?.querySelector('.eq-checked');
        if (note) note.textContent = lastChecked ? `GitHub last checked at ${lastChecked.toLocaleTimeString([], {hour: 'numeric', minute: '2-digit'})}.` : 'GitHub not checked yet.';
    }

    async function open() {
        const q = await load();
        if (!q) { hooks.report('The edit queue is available for GitHub projects.'); return; }
        await preload(q);
        dialog?.remove();
        dialog = document.createElement('dialog');
        dialog.className = 'appearance-dialog edit-queue-dialog';
        dialog.setAttribute('aria-label', 'Edit queue');
        panel = createEditQueuePanel({
            state: q,
            respond: hooks.respond && (async (request, path, from, to) => {
                if (path !== hooks.openPath()) throw new Error('Open the matching chapter first.');
                await hooks.respond!(request, path, from, to);
                dialog?.close();
            }),
            textOf,
            apply: c => { if (c.file === hooks.openPath()) hooks.apply(c); },
            save: next => { void save(next); },
            canApply: f => f === hooks.openPath() || f === 'ms/manuscript.json',
            openFile: f => { dialog?.close(); void hooks.showDocument(f).then(open); },
            reveal: (_f, from, to) => { dialog?.close(); hooks.reveal(from, to); },
        });
        const footer = document.createElement('div');
        footer.className = 'eq-footer';
        const checked = document.createElement('p');
        checked.className = 'eq-checked';
        const now = document.createElement('button');
        now.type = 'button';
        now.textContent = 'Check GitHub now';
        now.addEventListener('click', () => { now.disabled = true; void check().finally(() => { now.disabled = false; }); });
        const close = document.createElement('button');
        close.type = 'button';
        close.textContent = 'Close';
        close.addEventListener('click', () => dialog?.close());
        footer.append(checked, now, close);
        dialog.append(panel.element, footer);
        hooks.root.append(dialog);
        updateChecked();
        if (dialog.showModal) dialog.showModal(); else dialog.setAttribute('open', '');
        panel.element.querySelector<HTMLElement>('.eq-action')?.focus();
    }

    /** Called when the project changes. */
    function reset() { state = null; stateFor = null; saved.clear(); dialog?.remove(); dialog = null; }

    // Tick every minute: react to a project switch at once, check GitHub every ten minutes.
    let tickSession: string | null = null;
    let lastAttempt = 0;
    function tick() {
        const id = supported() ? hooks.session()?.id ?? null : null;
        if (id !== tickSession) { reset(); tickSession = id; hooks.availability?.(Boolean(id)); lastAttempt = 0; }
        if (id && Date.now() - lastAttempt >= CHECK_EVERY_MS) { lastAttempt = Date.now(); void check(); }
    }
    const timer = window.setInterval(tick, 60 * 1000);
    window.setTimeout(tick, 5000);
    return {supported, open, check, reset, liveChanged: () => panel?.refresh(), dispose: () => window.clearInterval(timer)};
}
