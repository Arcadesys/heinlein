// Development/test entry only; never imported by src/main.ts or production builds.
// Prototype: one chapter in the real Studio editor beside the edit queue.
// Typing in the chapter re-checks every pending edit live.
import '../../src/fonts.bundle';
import '../../src/style.css';
import '../../src/editQueue/editQueue.css';
import {createEditor} from '../../src/editor';
import {createEditQueuePanel} from '../../src/editQueue/panel';
import {addItems, emptyQueue, parseQueue, type QueueState} from '../../src/editQueue/model';
import {itemsFromChange} from '../../src/editQueue/ingestDiff';
import {itemsFromFindings} from '../../src/editQueue/ingestSwarm';

const FILE = 'ms/sample/04-chapter-4/01-chapter-4.md';
const KEY = 'heinlein-edit-queue-fixture';
const BEFORE = [
    '# Chapter 4',
    'Mara was walking out of the corner store with a lemon ice in hand. The heat had made the sidewalk soft.',
    "Seeing her brought a smile to Theo's face. He had halfway expected to find the twins in the parking lot.",
    'What happened instead was much, much worse.',
    'Their eyes met. Theo waved. "Hey!" he yelled, a little bounce in his step. "What\'s up?"',
    'Mara shuffled her feet. "It isn\'t you, Theo," she said with great difficulty. "It\'s my mom."',
    'Theo let out the breath he had been holding.',
].join('\n\n') + '\n';
const AFTER = BEFORE
    .replace('What happened instead was much, much worse.\n\n', '')
    .replace(' she said with great difficulty.', ' she said.')
    .replace('Theo let out the breath he had been holding.', 'Theo breathed out.');

function seed(before: string, after: string, pr: string): QueueState {
    const q = emptyQueue();
    addItems(q, itemsFromChange({file: FILE, chapter: 'Chapter 4', before, after}, {kind: 'github', label: `PR #${pr}`, ref: pr}, `Merged into main as PR #${pr}.`));
    const twins = before.indexOf('the twins') >= 0 ? 'He had halfway expected to find the twins' : undefined;
    addItems(q, itemsFromFindings({file: FILE, chapter: 'Chapter 4', text: before}, [
        {evidence: twins, issue: 'Who are the twins? This is their first mention.', editor: 'Contextual'},
        {issue: 'Does this chapter need a beat showing Theo walking home alone?', editor: 'Pacing'},
    ], 'fixture-run'));
    return q;
}

const app = document.querySelector<HTMLElement>('#app')!;
app.innerHTML = `<style>
.eq-fixture{display:grid;grid-template-columns:minmax(0,1fr) minmax(24rem,42%);height:100vh}
.eq-fixture-editor{overflow:auto;border-right:2px solid var(--border-strong)}
.eq-fixture-queue{overflow:auto}
@media (max-width:900px){.eq-fixture{grid-template-columns:1fr;grid-template-rows:40vh 1fr}.eq-fixture-editor{border-right:0;border-bottom:2px solid var(--border-strong)}}
</style><main class="eq-fixture"><div class="eq-fixture-editor" aria-label="Chapter"></div><aside class="eq-fixture-queue" aria-label="Edit queue"></aside></main>`;
const editorHost = app.querySelector<HTMLElement>('.eq-fixture-editor')!;
const queueHost = app.querySelector<HTMLElement>('.eq-fixture-queue')!;

function mount(text: string, state: QueueState) {
    editorHost.replaceChildren(); queueHost.replaceChildren();
    let panel: ReturnType<typeof createEditQueuePanel> | null = null;
    let timer = 0;
    const editor = createEditor(editorHost, text, () => { clearTimeout(timer); timer = window.setTimeout(() => panel?.refresh(), 150); }, () => {});
    panel = createEditQueuePanel({
        state,
        textOf: f => (f === FILE ? editor.text() : null),
        apply: c => editor.restorePassage(c.from, c.to, c.insert),
        save: s => localStorage.setItem(KEY, JSON.stringify(s)),
        reveal: (_f, from, to) => editor.selectPassage(from, to),
    });
    queueHost.append(panel.element);
    Object.assign(window, {editQueueFixture: {editor, panel, state, load}});
}

/** Loads a real chapter change (before/after texts) into the prototype. */
function load(before: string, after: string, pr = '52') {
    const q = seed(before, after, pr);
    localStorage.setItem(KEY, JSON.stringify(q));
    mount(before, q);
}

mount(BEFORE, seed(BEFORE, AFTER, '52'));
// The queue is saved on every decision; reading it back proves it round-trips.
Object.assign(window, {editQueueSaved: () => parseQueue(localStorage.getItem(KEY))});
export {BEFORE, AFTER, FILE};
