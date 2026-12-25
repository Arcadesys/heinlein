import {confirmReviewChange} from './reviewDecisions';
import type { LocalCore, ProposalReview, ProposalReceipt, RepositorySession, ReviewResult } from './localCore';
import { isNativeOrigin, originProvider } from './localCore';
import {createProposalDiff} from './proposalDiff';
import {collectRevisions, revisionQueue, revisionStatus, type Revision} from './revisions';

import {button, el} from './studioControls';
import {changedRanges, hearIt, hush, scenePage, type EditPlace} from './editPlace';

interface Hooks {
  root: HTMLElement;
  repository(): RepositorySession | null;
  /** Resolves to the reason when the host refused to start the action. */
  run(action: () => Promise<void>): Promise<string | void>;
  changed(path: string): Promise<void>;
  report(message: string, error?: boolean): void;
  applied?(receiptId: string): void;
  /** Opens a saved in-app review on its scene so the writer can decide with the full review context. */
  openReview?(reviewId: string, path: string): Promise<void> | void;
  /** With a book open, decisions fill the window as the Edit place. */
  place?: EditPlace;
}
const countByScene = (decisions: Revision[][]) => {
  const counts = new Map<string, number>();
  for (const [{path}] of decisions) counts.set(path, (counts.get(path) ?? 0) + 1);
  return counts;
};
export function createProposalPanel(core: LocalCore, hooks: Hooks) {
  const supported = Boolean(core.listProposals && core.reviewProposal && core.reviewProposalRevert && core.applyProposalReview && core.cancelProposalReview);
  const dialogs = new Map<HTMLDialogElement, () => void>();
  let version = 0;
  let disposed = false;
  let loading = false;
  let query = '';
  let progressNote = '';
  let progressError = false;
  // The status bar sits behind the Revisions dialog, so the last outcome is repeated inside it.
  let lastReport: {message: string; error: boolean} | null = null;
  const say = (message: string, error = false) => { lastReport = {message, error}; hooks.report(message, error); };
  /** The open Edit place and the way to show a scene in it. */
  /** The scene last looked at in Edit, to stay beside it once everything is decided. */
  let lastScene: string | null = null;
  let edit: {node: HTMLDialogElement; show(path: string): void} | null = null;
  function remove(node: HTMLDialogElement) {
    dialogs.delete(node);
    // The tabs and strip go home first: closing a dialog that holds them would drop them.
    if (edit?.node === node) { edit = null; hush(); hooks.place!.leave(); }
    if (node.open) node.close?.(); node.remove();
  }
  function clear() { version++; lastScene = null; query = progressNote = progressUndo = ""; progressError = false; loading = false; for (const cancel of [...dialogs.values()]) cancel(); }
  function dialog(title: string) {
    const node = el('dialog', '', 'appearance-dialog proposal-dialog'); node.setAttribute('aria-label', title); node.append(el('h2', title)); return node;
  }
  function display(node: HTMLDialogElement, cancel: () => void) {
    dialogs.set(node, cancel); hooks.root.append(node);
    node.addEventListener('cancel', event => { event.preventDefault(); cancel(); });
    if (node.showModal) node.showModal(); else node.setAttribute('open', '');
    node.querySelector('button')?.focus();
  }
  const attribution = (origin: ProposalReview['origin']) => isNativeOrigin(origin)
    ? `Native ${originProvider(origin)} suggestion · Model: ${origin.model} · Request: ${origin.requestId} · Provider metadata, not authenticated authorship`
    : `Unverified local MCP client: ${origin.clientLabel} · Session: ${origin.sessionId}`;
  function review(view: ProposalReview): Promise<boolean> {
    return new Promise(resolve => {
      const node = dialog(view.kind === 'revert' ? 'Review guarded revert' : 'Review whole-scene proposal');
      node.append(el('p', view.path, 'path'));
      const origin = el('details', '', 'proposal-attribution');
      origin.append(el('summary', 'Suggestion source'), el('p', attribution(view.origin)));
      node.append(origin);
      node.append(createProposalDiff(view.baseText, view.replacementText));
      const fullSource = el('details', '', 'proposal-full-source');
      fullSource.append(el('summary', 'Show full original and replacement'));
      const columns = el('div', '', 'proposal-comparison');
      for (const [title, text] of [['Before · exact current source', view.baseText], ['After · exact replacement', view.replacementText]]) {
        const section = el('section'); section.append(el('h3', title)); const source = el('pre', text, 'source-text'); source.tabIndex = 0; section.append(source); columns.append(section);
      }
      fullSource.append(columns); node.append(fullSource);
      const hashes = el('details', '', 'proposal-bindings');
      hashes.append(el('summary', 'Exact review bindings'), el('p', `Proposal: ${view.proposalId}`), el('p', `Base SHA-256: ${view.baseHash}`), el('p', `Replacement SHA-256: ${view.replacementHash}`), el('p', `Whole-scene diff SHA-256: ${view.diffHash}`));
      node.append(hashes, el('p', 'Accept applies this exact comparison. Changed source or pending recovery will stop the operation.', 'muted'));
      let done = false;
      const finish = (yes: boolean) => { if (done) return; done = true; remove(node); resolve(yes); };
      node.append(button('Cancel', () => finish(false)), button(view.kind === 'revert' ? 'Continue to native confirmation' : 'Accept revision', () => finish(true), 'primary'));
      display(node, () => finish(false));
    });
  }
  async function change(id: string, kind: 'apply' | 'revert', guard?: () => string | null, presenter?: (view: ProposalReview) => Promise<boolean>, prepare?: () => Promise<string>): Promise<boolean> {
    const repositoryId = hooks.repository()?.id; const current = version;
    if (!repositoryId || disposed) return false;
    let applied = false, ran = false;
    lastReport = null;
    const refused = await hooks.run(async () => {
      ran = true;
      let view: ProposalReview | null = null;
      let submitted = false;
      try {
        const before = guard?.(); if (before) throw new Error(before);
        if (prepare) id = await prepare();
        if (disposed || current !== version || repositoryId !== hooks.repository()?.id) return;
        view = kind === 'apply' ? await core.reviewProposal!(repositoryId, id) : await core.reviewProposalRevert!(repositoryId, id);
        if (disposed || current !== version || repositoryId !== hooks.repository()?.id) return;
        const loaded = guard?.(); if (loaded) throw new Error(loaded);
        if (!await (presenter ?? review)(view)) { say('Review canceled. The manuscript was not changed.'); return; }
        if (disposed || current !== version || repositoryId !== hooks.repository()?.id) return;
        const reviewed = guard?.(); if (reviewed) throw new Error(reviewed);
        submitted = true;
        const outcome = await core.applyProposalReview!(repositoryId, {reviewId: view.id, proposalId: view.proposalId, baseHash: view.baseHash, replacementHash: view.replacementHash, diffHash: view.diffHash});
        if (disposed || current !== version || repositoryId !== hooks.repository()?.id) return;
        if (!outcome) { say('Native confirmation canceled. The manuscript was not changed.'); return; }
        if (outcome.receipt.status !== 'failed') await hooks.changed(outcome.receipt.path);
        const completed = outcome.receipt.status === 'completed';
        const result = completed
          ? `${kind === 'revert' ? 'Proposal reverted' : 'Proposal applied'} to ${outcome.receipt.path}. An attributed local receipt has been kept.`
          : `The change could not be confirmed. Check History and ${outcome.receipt.path} before trying again.`;
        say(outcome.warning ?? result, !completed);
        applied = !outcome.warning && outcome.receipt.status === 'completed';
        if(kind==='apply'&&!outcome.warning&&outcome.receipt.status==='completed'){lastApplied={receiptId:outcome.receipt.revertAvailable?outcome.receipt.id:'',path:outcome.receipt.path};if(outcome.receipt.revertAvailable)hooks.applied?.(outcome.receipt.id);}
      } catch (error) {
        say(`Proposal operation stopped: ${String(error)}${submitted ? ' Check the local receipts and current source before any retry.' : ''}`, true);
      } finally {
        if (view) await core.cancelProposalReview!(repositoryId, view.id).catch(() => {});
      }
    });
    if (!ran) say(`Nothing was applied. ${typeof refused === 'string' ? refused : 'Save your scene and resolve any local recovery, then accept again.'}`, true);
    return applied;
  }
  function receiptItem(receipt: ProposalReceipt, node: HTMLDialogElement) {
    const item = el('article', '', 'proposal-receipt');
    if (receipt.baseText !== undefined && receipt.replacementText !== undefined) item.append(createProposalDiff(receipt.baseText, receipt.replacementText));
    const metadata = el('details'); metadata.append(el('summary', 'Technical details'));
    metadata.append(el('h3', `${receipt.kind === 'reject' ? 'Reject' : receipt.kind === 'revert' ? 'Revert' : 'Apply'} · ${receipt.path} · ${receipt.status}`), el('p', attribution(receipt.origin)),
      el('p', `Author action: ${receipt.kind === 'reject' ? 'Studio explicit rejection' : receipt.authorAction === 'studioAuthorAccept' ? 'Studio Accept' : 'Studio native confirmation'} · Receipt: ${receipt.id}`), el('p', `Proposal: ${receipt.proposalId}`),
      el('p', `Base: ${receipt.baseHash}`, 'path'), el('p', `Replacement: ${receipt.replacementHash}`, 'path'), el('p', `Diff: ${receipt.diffHash}`, 'path'));
    if (receipt.parentReceiptId) metadata.append(el('p', `Reverts receipt: ${receipt.parentReceiptId}`));
    metadata.append(el('p', 'These local records are not an authenticated revision ledger.'));
    item.append(metadata);
    if (receipt.message) item.append(el('p', receipt.message, receipt.status === 'completed' ? 'muted' : 'drafting-warning'));
    if (receipt.revertAvailable) item.append(button('Review revert', () => { remove(node); void change(receipt.id, 'revert'); }));
    return item;
  }
  let progressUndo = '';
  let lastApplied: {receiptId: string; path: string} | null = null;
  const sourceKind = (r: Revision) => r.review ? 'review' : r.proposal?.origin.kind === 'localMcp' ? 'external' : 'suggestion';
  function who(r: Revision) {
    const named = r.review?.edit.provenance?.map(p => p.displayName).filter(Boolean) ?? [];
    if (named.length) return [...new Set(named)].join(', ');
    if (r.review) return 'Heinlein review';
    if (r.receipt) return r.source;
    return r.proposal?.origin.kind === 'localMcp' ? (r.proposal.origin.clientLabel || 'External suggestion') : 'Heinlein suggestion';
  }
  /** From the first page to the last, and down each scene. */
  function readingOrder(decisions: Revision[][], place: EditPlace) {
    const down = ({before = '', after = '', review}: Revision) => {
      if (review) return review.edit.fromUtf8;
      let at = 0; while (at < before.length && before[at] === after[at]) at++;
      return at;
    };
    const keyed = new Map(decisions.map(group => [group, {scene: place.order(group[0].path), at: down(group[0])}]));
    return decisions.sort((a, b) => keyed.get(a)!.scene - keyed.get(b)!.scene || keyed.get(a)!.at - keyed.get(b)!.at);
  }
  function focusDecision(node: HTMLDialogElement) {
    const heading = node.querySelector<HTMLElement>('.revision-location');
    const target = heading ?? node.querySelector<HTMLElement>('.revision-filters button:last-child');
    target?.focus({preventScroll: true});
    // In Edit the decision scrolls in its own column.
    const scroller = decisionArea(node);
    if (scroller.scrollHeight > scroller.clientHeight) target?.scrollIntoView?.({block:'start'});
    // Large type or a long unchanged lead-in can put the actual edit below the fold.
    const change = node.querySelector<HTMLElement>('.revision-current :is(del,ins)');
    if (!heading || !change) return;
    const bounds = scroller.getBoundingClientRect();
    const passage = change.closest('.revision-passage')!.getBoundingClientRect();
    const firstLine = change.getClientRects?.()[0];
    if (firstLine && firstLine.bottom > Math.min(bounds.bottom, passage.bottom)) {
      change.tabIndex = -1;
      change.focus({preventScroll: true});
      change.scrollIntoView?.({block:'center'});
    }
  }
  /** `at` is a place in the queue, or the scene to start with. `replacing` stays up until the new one is ready, so nothing flashes. */
  async function open(at: number | string | null = 0, replacing: HTMLDialogElement | null = null) {
    if (!supported || !hooks.repository() || disposed || loading || [...dialogs.keys()].some(node => node !== replacing)) return;
    loading = true; const current = version; const repositoryId = hooks.repository()!.id;
    try {
      const [proposalResult, reviewResult] = await Promise.allSettled([
        core.listProposals!(repositoryId), core.listReviews?.(repositoryId) ?? Promise.resolve([]),
      ]);
      if (disposed || current !== version || repositoryId !== hooks.repository()?.id) return;
      const listing = proposalResult.status === 'fulfilled' ? proposalResult.value : {pending: [], receipts: []};
      const reviews = reviewResult.status === 'fulfilled' ? reviewResult.value : [];
      const revisions = collectRevisions(listing, reviews);
      const place = hooks.place?.shown() ? hooks.place : null;
      let position = typeof at === 'number' ? at : 0;
      const initial = typeof at === 'string' ? at : null;
      /** A scene with nothing to decide, chosen on the strip. */
      let quiet: string | null = null;
      const node = dialog('Changes to decide');
      node.classList.add('revisions-dialog');
      const side = place ? el('section', '', 'edit-side') : node, main = el('div', '', 'edit-main');
      const heading = node.querySelector('h2')!;
      if (place) { node.classList.add('edit-place'); side.setAttribute('aria-label', 'Decision'); main.append(el('div', '', 'edit-page-loading'), side); node.append(main); }
      const close = () => remove(node);
      const count = el('p', '', 'revision-count'); count.setAttribute('role', 'status');
      const search = el('input'); search.type = 'search'; search.placeholder = 'Find a scene or phrase'; search.value = query; search.setAttribute('aria-label', 'Find revisions');
      search.hidden = !query;
      const searchToggle = button('Search', () => { search.hidden = !search.hidden; if (!search.hidden) search.focus(); else { query = search.value = ''; render(); } });
      searchToggle.setAttribute('aria-label', 'Search revisions');
      const toolbar = el('div', '', 'revision-toolbar');
      if (place) toolbar.append(searchToggle); else toolbar.append(heading, searchToggle, button('Close', close));
      if (place) heading.remove();
      side.append(toolbar, search);
      const incomplete = proposalResult.status === 'rejected' || reviewResult.status === 'rejected';
      const progress = el('div', '', 'revision-next'); progress.setAttribute('role', 'status');
      if (progressNote) {
        progress.append(el('span', progressNote));
        if (progressError) progress.classList.add('drafting-warning');
        if (progressUndo) { const receiptId = progressUndo; progress.append(button('Undo', () => { remove(node); void change(receiptId, 'revert'); }, 'revision-undo')); }
      }
      progressNote = ''; progressError = false; progressUndo = '';
      side.append(progress);
      function loadFailure(message: string, reason: unknown) {
        const box = el('div', '', 'revision-load-error');
        box.append(el('p', message, 'drafting-warning'), button('Try again', () => {close(); void open();}));
        const details = el('details'); details.append(el('summary', 'Load error details'), el('pre', String(reason))); box.append(details);
        side.append(box);
      }
      if (proposalResult.status === 'rejected') loadFailure('External proposals and revision history could not be loaded.', proposalResult.reason);
      if (reviewResult.status === 'rejected') loadFailure('Saved in-app reviews could not be loaded.', reviewResult.reason);
      const tabs = el('div', '', 'revision-filters');
      const content = el('div', '', 'revision-list');
      const nav = el('div', '', 'revision-nav');
      const previous = button('Previous', () => move(-1));
      const next = button(place ? 'Decide later' : 'Next', () => move(1));
      nav.append(previous, next);
      let history = !place && !revisions.some(r => r.status === 'pending') && revisions.length > 0;
      const decide = button('', () => { history = false; quiet = null; position = 0; render(); });
      const records = button('', () => { history = true; render(); });
      tabs.append(decide, records);
      side.append(tabs, count, content, nav);
      if (place) toolbar.prepend(tabs);
      function move(delta: number) {
        if (quiet === null) position += delta;
        quiet = null;
        render();
        focusDecision(node);
      }
      search.addEventListener('input', () => { query = search.value; quiet = null; position = 0; render(); });
      function refreshRows(record?: ReviewResult) {
        if (record) {
          // Rejecting an option may split one group or leave a single independent suggestion.
          const updated = new Map(collectRevisions(listing, [record]).filter(row => row.review).map(row => [row.id, row]));
          for (const [index, row] of revisions.entries()) {
            const replacement = updated.get(row.id);
            if (row.review?.reviewId === record.reviewId && replacement) revisions[index] = replacement;
          }
        }
        render();
        if (!history) focusDecision(node);
      }
      function render() {
        const {decisions, history: entries, status} = revisionQueue(revisions, incomplete);
        if (place) readingOrder(decisions, place);
        decide.textContent = `To decide ${decisions.length}`;
        records.textContent = `History ${entries.length}`;
        decide.setAttribute('aria-pressed', String(!history));
        records.setAttribute('aria-pressed', String(history));
        const match = (r: Revision) => !query || [r.path, r.reason, r.before, r.after, who(r)].join('\n').toLocaleLowerCase().includes(query.toLocaleLowerCase());
        const shown = decisions.filter(group => group.some(match));
        if (typeof at === 'string') { position = Math.max(0, shown.findIndex(group => group[0].path === at)); at = 0; }
        position = Math.min(position, Math.max(0, shown.length - 1));
        if (place && !history && !query && !shown.length && !incomplete) quiet ??= lastScene ?? initial;
        previous.disabled = position === 0;
        next.disabled = position >= shown.length - 1;
        nav.hidden = history || quiet !== null || shown.length < 2;
        count.textContent = status;
        count.hidden = !status || quiet !== null && status === 'All decided';
        content.replaceChildren();
        content.scrollTop = 0;
        if (history) {
          for (const row of entries.filter(match)) content.append(revisionItem(row, node, refreshRows, position));
        } else if (quiet !== null) {
          const box = el('div', '', 'edit-empty'), message = el('p', shown.length ? `Nothing to decide in “${place!.name(quiet)}”.` : 'Nothing left to decide.'); message.tabIndex = -1; message.className = 'revision-location';
          box.append(message);
          if (shown.length) box.append(button('Go to the next decision', () => {
            const from = place!.order(quiet!), ahead = shown.findIndex(group => place!.order(group[0].path) > from);
            quiet = null; position = Math.max(0, ahead); render(); focusDecision(node);
          }));
          else box.append(button('Back to Write', close, 'primary'));
          content.append(box);
        } else if (shown.length) {
          const group = shown[position];
          const location = el('h3', `${position + 1} of ${shown.length} · ${place?.name(group[0].path) ?? group[0].path}`, 'revision-location');
          location.tabIndex = -1;
          content.append(location);
          const options = el('div', '', 'revision-options');
          const slot = el('div', '', 'revision-current');
          function showChoice(index: number) {
            [...options.children].forEach((b,i) => b.setAttribute('aria-pressed', String(i === index)));
            const current = revisionItem(group[index], node, refreshRows, position, group.length > 1);
            slot.replaceChildren(current);
            if (place) showPage(group[index].path, group[index]);
          }
          if (group.length > 1) {
            group.forEach((_,i) => options.append(button(`Option ${i+1}`, () => showChoice(i))));
            content.append(options);
          }
          content.append(slot);
          showChoice(0);
        }
        if (place) {
          // Going on without deciding sits just above the two answers.
          const answers = content.querySelector('.revision-actions'); if (answers && !nav.hidden) answers.before(nav); else side.append(nav);
          const path = quiet ?? (history ? null : shown[position]?.[0].path ?? null);
          if (quiet !== null) showPage(quiet, null); else if (path === null) { pageRequest++; drawn = null; main.firstElementChild!.replaceWith(el('div', '', 'edit-page-loading')); }
          if (path) lastScene = path;
          follow(decisions, path);
        }
        if (!content.childElementCount && !incomplete) content.append(el('p', query ? 'No revisions match your search.'
          : history ? 'No history yet.' : entries.length ? 'No pending suggestions.' : 'Suggestions will appear here for your approval.'));
      }
      let pageRequest = 0, drawn: string | null = null;
      /** The scene beside the decision, with the words in question in the middle of it. */
      function showPage(path: string, revision: Revision | null) {
        const request = ++pageRequest;
        void place!.scene(path).catch(() => null).then(scene => {
          if (request !== pageRequest || !node.isConnected && drawn !== null) return;
          const page = scene ? scenePage(scene, revision ? changedRanges(scene.text, revision) : [], () => { remove(node); place!.write(path); }) : el('div', '', 'edit-page-loading');
          const old = main.firstElementChild as HTMLElement, top = drawn === path ? old.scrollTop : 0;
          old.replaceWith(page); page.scrollTop = top; drawn = path;
          const mark = page.querySelector('mark'); if (!mark?.getBoundingClientRect) return;
          const a = mark.getBoundingClientRect(), b = page.getBoundingClientRect();
          if (a.top < b.top || a.bottom > b.bottom) page.scrollTop += a.top - b.top - b.height / 3;
        });
      }
      function follow(decisions: Revision[][], path: string | null) {
        byScene = countByScene(decisions);
        place!.changed(path, byScene);
      }
      if (place) {
        node.addEventListener('keydown', event => {
          if (history || quiet !== null || event.metaKey || event.ctrlKey || event.altKey || event.repeat || (event.target as HTMLElement).closest('input,textarea,select')) return;
          const answer = side.querySelector<HTMLButtonElement>(`.revision-actions button[data-key="${event.key.toLowerCase()}"]`);
          if (answer && !answer.disabled) { event.preventDefault(); answer.click(); }
        });
        const shown = {node, show(path: string) {
          history = false; query = search.value = '';
          const at = readingOrder(revisionQueue(revisions, incomplete).decisions, place).findIndex(group => group[0].path === path);
          if (at < 0) quiet = path; else { quiet = null; position = at; }
          render(); focusDecision(node);
        }};
        place.enter(node); edit = shown;
      }
      render();
      display(node, close);
      if (replacing) remove(replacing);
      if (place) focusDecision(node);
      if (!incomplete && !progress.textContent && node.scrollHeight > node.clientHeight) focusDecision(node);
    } catch (error) { hooks.report(`Changes to decide could not be loaded: ${String(error)}`, true); }
    finally { if (current === version) loading = false; }
  }
  function revisionItem(revision: Revision, node: HTMLDialogElement, render: (record?: ReviewResult) => void, position: number, alternative = false) {
    const item = el('article', '', 'proposal-entry revision-entry'); item.dataset.revisionId = revision.id;
    item.dataset.status = revision.status; item.dataset.source = sourceKind(revision);
    const body = el('div', '', 'revision-body');
    if (revision.status !== 'pending') item.append(el('h3', revision.path, 'path'));
    item.append(body);
    const state = el('p', revision.status === 'pending' ? '' : `${revisionStatus[revision.status]} · ${who(revision)}`, 'revision-state');
    state.hidden = revision.status === 'pending';
    body.append(state);
    if (revision.receipt) {body.append(receiptItem(revision.receipt, node)); return item;}
    const passage = el('div', '', 'revision-passage');
    body.append(passage);
    if (revision.refreshed) body.append(el('p', 'Updated comparison · your saved edits elsewhere in the scene are preserved.'));
    if (revision.unavailable) body.append(el('p', revision.unavailable, 'drafting-warning'));

    if (revision.before !== undefined && revision.after !== undefined) passage.append(createProposalDiff(revision.before, revision.after, false, revision.status === 'pending',
      // In Edit the scene itself stands beside the change, so the change needs no lines around it.
      node.classList.contains('edit-place') ? 0 : 2));
    else body.append(el('p', 'Open the full comparison to see the exact changes.'));
    if (revision.reason) passage.append(el('p', revision.reason, 'revision-reason'));
    if (revision.status === 'pending') passage.append(el('p', who(revision), 'revision-by'));
    if (revision.status !== 'pending' && revision.status !== 'outdated') return item;
    const actions = el('div', '', 'revision-actions');
    const accept = button('Accept', () => {
      const repositoryId = hooks.repository()?.id; if (!repositoryId) return;
      decisionArea(node).querySelectorAll<HTMLButtonElement|HTMLInputElement>('button,input').forEach(control => {control.disabled = true;});
      const displayed = async (view: ProposalReview) => {
        if (revision.proposal) {
          const p = revision.proposal;
          if (view.baseHash !== p.baseHash || view.replacementHash !== p.replacementHash || view.diffHash !== p.diffHash
            || view.baseText !== revision.before || view.replacementText !== revision.after) throw new Error('This revision changed since it was displayed. Refresh and accept the updated comparison.');
        } else if (revision.review) {
          const a = isNativeOrigin(view.origin) ? view.origin.review : null;
          if (!isNativeOrigin(view.origin) || (revision.review.schemaVersion === 2
            && (!a || a.reviewId !== revision.review.reviewId || a.findingId !== revision.review.edit.id
            || (revision.review.edit.fingerprint && a.fingerprint !== revision.review.edit.fingerprint)))) throw new Error('This suggestion changed since it was displayed. Refresh and accept the updated comparison.');
        }
        return true;
      };
      const refreshAfter = async (operation: Promise<boolean | void>) => {
        lastApplied = null;
        const applied = await operation;
        if (!node.isConnected || repositoryId !== hooks.repository()?.id || disposed) return;

        if (!applied && lastReport) { progressNote = lastReport.message; progressError = lastReport.error; }
        const result = lastApplied as {receiptId: string; path: string} | null;
        if (applied) {
          progressNote = `Applied to ${result?.path ?? revision.path}. Your text is updated.`;
          progressUndo = result?.receiptId ?? '';
        }
        if (hooks.place?.shown()) await open(position, node); else { remove(node); await open(position); }
        const refreshed = [...dialogs.keys()].find(dialog => dialog.classList.contains('revisions-dialog'));
        if (refreshed) focusDecision(refreshed);
      };
      if (revision.review) {
        const {reviewId, edit} = revision.review;
        void refreshAfter(change('', 'apply', undefined, displayed, async () => {
          if (edit.conflictGroup && !edit.selected) {
            if (!core.chooseReviewEdit) throw new Error('Choose this alternative in its saved review first.');
            const chosen = await core.chooseReviewEdit(repositoryId, reviewId, edit.id);
            confirmReviewChange(chosen, reviewId, edit.id, 'choose', revision.review?.revision);
            if (!node.isConnected || disposed || repositoryId !== hooks.repository()?.id)
              throw new Error('The review was closed before the change could be prepared.');
          }
          return (await core.prepareReviewEdit!(repositoryId, reviewId, edit.id)).proposalId;
        }));
      } else if (revision.proposal) void refreshAfter(change(revision.proposal.id, 'apply', undefined, displayed));
    }, 'primary');
    accept.disabled = Boolean(revision.unavailable || (revision.review && !core.prepareReviewEdit)
      || (revision.proposal && (revision.before === undefined || revision.after === undefined)));
    actions.append(accept);
    if (revision.review && core.rejectReviewEdit) actions.append(button(alternative ? 'Decline option' : 'Keep mine', () => {void keepReview(revision, item, render);}));
    else if (revision.proposal && core.rejectProposal) actions.append(button('Keep mine', () => {void reject(revision.proposal!.id, item, receipt => {
      revision.status = 'kept';
      revision.receipt = {...receipt, baseText:receipt.baseText ?? revision.before, replacementText:receipt.replacementText ?? revision.after};
      render();
    });}));
    const more = el('details', '', 'revision-more');
    more.append(el('summary', 'Details'));
    const menu = el('div', '', 'revision-more-menu');
    const full = button(revision.review ? 'Compare passage' : 'Full comparison', () => {
      if (revision.review) {
        // Viewing alternatives must never persist a choice or invalidate prepared edits.
        const preview = dialog('Compare passage');
        const close = () => { remove(preview); full.focus(); };
        preview.append(el('p', revision.path), createProposalDiff(revision.before!, revision.after!), button('Close comparison', close));
        display(preview, close);
      } else if (revision.proposal) { remove(node); void change(revision.proposal.id, 'apply'); }
    });
    full.disabled = revision.review ? revision.before === undefined || revision.after === undefined : Boolean(revision.unavailable); menu.append(full);
    if (revision.review && hooks.openReview) {
      const {reviewId} = revision.review;
      menu.append(button('Open in review', () => {remove(node); void Promise.resolve(hooks.openReview!(reviewId, revision.path)).catch(error => hooks.report(`The review could not be opened: ${String(error)}`, true));}));
    }
    if (revision.proposal) {
      const source = el('details'); source.append(el('summary', 'Suggestion source'), el('p', attribution(revision.proposal.origin))); menu.append(source);
    }
    more.append(menu); passage.append(more);
    body.append(actions);
    if (node.classList.contains('edit-place')) {
      // Why first, then the words now and the words offered, then the answers.
      const reason = passage.querySelector('.revision-reason'), by = passage.querySelector('.revision-by');
      passage.prepend(...[by, reason].filter(part => part !== null));
      if (by) by.textContent = `From ${by.textContent}`;
      passage.querySelectorAll('.question-comparison h4').forEach((title, index) => { title.textContent = index % 2 ? 'Change to' : 'Now'; });
      const hear = hearIt(() => [...passage.querySelectorAll('.question-comparison > section:nth-of-type(2) .question-diff-text')].map(words => words.textContent).join('\n'));
      if (hear) more.before(hear);
      [...actions.children].forEach((answer, index) => {
        const key = index ? 'k' : 'a', hint = el('span', key.toUpperCase(), 'edit-key'); hint.setAttribute('aria-hidden', 'true');
        (answer as HTMLElement).dataset.key = key; answer.setAttribute('aria-keyshortcuts', key); answer.append(hint);
      });
    }
    return item;
  }
  /** The tabs and strip in Edit belong to the window, so a decision under way never switches them off. */
  const decisionArea = (node: HTMLElement) => node.querySelector<HTMLElement>('.edit-side') ?? node;
  function lockDecision(item: HTMLElement) {
    const controls = [...decisionArea(item.closest('dialog')!).querySelectorAll<HTMLButtonElement | HTMLInputElement>('button:enabled,input:enabled')];
    controls.forEach(control => control.disabled = true);
    return () => controls.forEach(control => control.disabled = false);
  }
  function decisionError(item: HTMLElement, message: string) {
    hooks.report(message, true);
    const progress = item.closest('dialog')?.querySelector<HTMLElement>('.revision-next');
    if (progress) {
      progress.textContent = message;
      progress.classList.add('drafting-warning');
      progress.tabIndex = -1;
      progress.focus();
    }
  }
  async function keepReview(revision: Revision, item: HTMLElement, render: (record?: ReviewResult) => void) {
    const repositoryId = hooks.repository()?.id; const current = version;
    if (!repositoryId || !revision.review || !core.rejectReviewEdit || disposed) return;
    const unlock = lockDecision(item);
    try {
      const {reviewId, edit} = revision.review;
      const updated = await core.rejectReviewEdit(repositoryId, reviewId, edit.id);
      if (disposed || current !== version || repositoryId !== hooks.repository()?.id) return;
      confirmReviewChange(updated, reviewId, edit.id, 'reject', revision.review.revision);
      unlock();
      render(updated);
      hooks.report('Kept your text. The suggestion remains in revision history.');
    } catch (error) {
      unlock();
      if (!disposed && current === version && repositoryId === hooks.repository()?.id)
        decisionError(item, `Decision could not be confirmed: ${String(error)}. Reopen Changes to decide to check history.`);
    }
  }
  async function reject(id: string, item: HTMLElement, decided: (receipt: ProposalReceipt) => void) {
    const repositoryId = hooks.repository()?.id; const current = version;
    if (!repositoryId || !core.rejectProposal || disposed) return;
    const unlock = lockDecision(item);
    try {
      const receipt = await core.rejectProposal(repositoryId, id);
      if (disposed || current !== version || repositoryId !== hooks.repository()?.id) return;
      if (receipt.kind !== 'reject' || receipt.status !== 'rejected' || receipt.proposalId !== id) throw new Error('Rejection was not confirmed');
      unlock();
      decided(receipt);
      hooks.report('Suggestion rejected. The manuscript was not changed.');
    } catch (error) {
      if (disposed || current !== version || repositoryId !== hooks.repository()?.id) return;
      unlock();
      decisionError(item, `Rejection could not be confirmed: ${String(error)}. Reopen Changes to decide to check receipts.`);
    }
  }
  /** How many changes wait for a decision; null when that could not be checked. */
  let byScene: ReadonlyMap<string, number> = new Map();
  async function waiting(): Promise<number | null> {
    const repository = hooks.repository();
    if (!supported || !repository || disposed) return 0;
    try {
      const [listing, reviews] = await Promise.all([core.listProposals!(repository.id), core.listReviews?.(repository.id) ?? Promise.resolve([])]);
      if (disposed || hooks.repository()?.id !== repository.id) return null;
      const {decisions} = revisionQueue(collectRevisions(listing, reviews), false);
      byScene = countByScene(decisions);
      return decisions.length;
    } catch { return null; }
  }
  return {supported, open, waiting,
    /** What waits in each scene, as of the last check. */
    get byScene() { return byScene; },
    get editing() { return edit !== null; },
    /** Go to a scene's decisions, from the strip. */
    show: (path: string) => edit?.show(path),
    close() { if (edit) remove(edit.node); },
    reviewProposal: (id: string, guard?: () => string | null, presenter?: (view: ProposalReview) => Promise<boolean>) => change(id, 'apply', guard, presenter), revert: (receiptId:string)=>change(receiptId,'revert'), clear, destroy() { disposed = true; clear(); }};
}
