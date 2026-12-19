import {reviewPacket, type PacketNote} from './reviewPacket';
import {evidenceTarget, noteControls, type NoteRequest} from './editorialNote';
import {checkReviewVersion, confirmReviewChange, decideReview} from './reviewDecisions';
import {createReviewActivity} from './reviewActivity';
import {renderMarkdown} from './markdown';
import type { LocalCore, QuestionStatus, ReviewEdit, ReviewResult, ReviewRequest, ReviewerDefinition, CustomReviewer, ReviewCoverage, ReviewProgress, ProposalOutcome } from './localCore';
import { createStageStrip } from './stageStrip';
import { agreementLabel, reviewersOf, consensusSentence, countDecisions, decisionKey, groupDecisions, stageOf, summarizeConsensus } from './consensus';
import { changedSpan, decisionLabel, invisibleChangeNote, lineageDelta, patchContext, waiting, type PatchContext } from './reviewComparison';
import type { ReviewMarkInput } from './reviewMarks';
import { formatKeys } from './shortcuts';
import type {CapturedLibraryScope} from './librarySnapshot';
import {createHeinleinHeader, setHeinleinStatus} from './heinleinHeader';
import './heinleinReview.css';
import { placeSuggestion, type AnchorRect } from './suggestionPlacement';
import { reviewerEditorForm, blankReviewer } from './reviewerEditor';
export interface ReviewScope {
    repositoryId: string;
    scope: 'scene' | 'chapter';
    snapshots: ReviewRequest['snapshots'];
    label: string;
    targetPaths?: string[];
    contextPaths?: string[];
    selectedRange?: {path: string; fromUtf8: number; toUtf8: number};
}
interface Hooks {
    rail?:boolean;
    closePane?():void;
    reviewChanged?(result:ReviewResult,scope:ReviewScope):void;
    capture(): ReviewScope | null;
    /** Read the current text for this exact saved scope without sending a review. */
    recapture?(previous: ReviewScope): Promise<ReviewScope>;
    chapterLabel?(): string | null;
    captureChapter?(): Promise<ReviewScope>;
    unavailable(reviewing?: boolean): string | null;
    recoveryUnavailable?(): string | null;
    reviewProposal(id: string, guard: () => string | null): Promise<void>;
    openConnection(): void;
    focusEditor(): void;
    headerTabs?: HTMLElement;
    visibilityChanged?(visible: boolean): void;
    approveReview?(run: () => Promise<ProposalOutcome | null>, guard: () => string | null): Promise<ProposalOutcome | null>;
    announce?(text: string): void;
    packetProject?(): string | undefined;
    respondToPacket?(note: PacketNote, request: NoteRequest, session: string): Promise<void>;
    respondToNote?(request: NoteRequest, path: string, repositoryId: string, expected: string | undefined, baseline: string | undefined): Promise<void>;
    jumpToEdit?(input: ReviewMarkInput, edit: ReviewEdit): Promise<boolean>;
    marksChanged?(input: ReviewMarkInput | null, report: (count: number | null) => void): void;
    /** Where the highlight for this suggestion is drawn, in viewport pixels, or null when it is not on screen. */
    anchorFor?(id: string): AnchorRect | null;
    /** Scrolls the manuscript so this suggestion's highlight is visible. Never moves the selection. */
    revealSuggestion?(id: string): void;
    suggestionScroller?(): HTMLElement | null;
}
// Native catalog allows 50 saved custom agents plus two built-ins.
const MAX_REVIEWERS = 52;
const bytes = (s: string) => new TextEncoder().encode(s).length;
const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`;
const size = (n: number) => n < 1024 ? plural(n, 'byte') : n < 1024 * 1024 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1024 / 1024).toFixed(2)} MiB`;
const wordCount = (s: string) => s.split(/\s+/).filter(Boolean).length;
const clip = (s: string, n: number) => { const c = [...s]; return c.length > n ? `${c.slice(0, n - 1).join('')}…` : s; };
function el<K extends keyof HTMLElementTagNameMap>(tag: K, text = '', cls = '') { const n = document.createElement(tag); n.textContent = text; n.className = cls; return n; }
function button(text: string, action: () => void, cls = '') { const n = el('button', text, cls); n.type = 'button'; n.onclick = action; return n; }
function icon(path: string, box = 14) { const ns = 'http://www.w3.org/2000/svg', svg = document.createElementNS(ns, 'svg'), p = document.createElementNS(ns, 'path'); svg.setAttribute('viewBox', `0 0 ${box} ${box}`); svg.setAttribute('width', String(box)); svg.setAttribute('height', String(box)); svg.setAttribute('aria-hidden', 'true'); svg.setAttribute('focusable', 'false'); p.setAttribute('d', path); p.setAttribute('fill', 'none'); p.setAttribute('stroke', 'currentColor'); p.setAttribute('stroke-width', '1.6'); p.setAttribute('stroke-linecap', 'round'); p.setAttribute('stroke-linejoin', 'round'); svg.append(p); return svg; }
function iconButton(label: string, path: string, action: () => void, cls: string, box = 14) { const n = button('', action, cls); n.setAttribute('aria-label', label); n.append(icon(path, box)); return n; }
function message(error: unknown) { return error && typeof error === 'object' && 'message' in error && typeof error.message === 'string' ? error.message : 'The review could not be completed. Retry when your connection is ready.'; }
function retryableCall(code: string | null) { return ['network', 'timeout', 'retryExhaustedNetwork', 'retryExhaustedTimeout', 'retryExhaustedProvider'].includes(code ?? ''); }
// Explicit author action only. Startup recovery continues to use retryableCall.
function manuallyRetryableCall(code: string | null) { return retryableCall(code) || ['invalidResponse', 'protocol', 'outputLimit', 'responseTooLarge', 'invalidAssessment', 'assessmentTooLong', 'invalidConsolidation'].includes(code ?? ''); }
function callFailure(code: string | null) {
    const reasons: Record<string, string> = {authentication: 'ChatGPT did not authorize this review call. Reconnect the same account before retrying. Completed results are saved.', retryExhaustedNetwork: 'Connection interrupted after three attempts. Successful chunks were kept.', retryExhaustedTimeout: 'The chunk timed out after three attempts. Successful chunks were kept.', retryExhaustedProvider: 'OpenAI remained unavailable after three attempts. Successful chunks were kept.', outputLimit: 'The model reached its response token limit before finishing the review.', timeout: 'The response timed out.', cancelled: 'The call was cancelled.', usageLimit: 'ChatGPT usage limit reached.', staleConnection: 'The ChatGPT account or model changed.', invalidReviewOrModel: 'The response did not match the selected model or review format.', incompleteReview: 'Consolidation needs all individual assessments to complete.', consolidationTooLarge: 'The individual assessments exceed the consolidation limit. Review a smaller scope; individual results are retained.', assessmentTooLong: 'A reading assessment exceeded the 2,000-character limit. Completed reviews and suggestions were kept.', invalidAssessment: 'A reading assessment was empty or contained unsupported characters. Completed reviews and suggestions were kept.', invalidConsolidation: 'The consolidated assessment did not match the required format. Individual reviews and suggestions were kept.', invalidConsolidationContext: 'The saved reviewer patch context could not be validated. Individual reviews and suggestions were kept.', invalidReview: 'The review response exceeded supported limits or could not be validated. Completed reviews and suggestions were kept.', responseTooLarge: 'The response exceeded the supported byte limit. Completed reviews and suggestions were kept.', invalidResponse: 'The response could not be validated.', protocol: 'The response could not be validated.', findingLimit: 'The retained suggestion limit was reached.'};
    return reasons[code ?? ''] ?? 'The call did not return a valid review.';
}
function safeCallDiagnostics(call: ReviewCoverage): ReviewCoverage['diagnostics'] {
    const d = call.diagnostics;
    if (!d) return undefined;
    const safe: NonNullable<ReviewCoverage['diagnostics']> = {};
    if (Number.isInteger(d.httpStatus) && d.httpStatus! >= 400 && d.httpStatus! <= 599) safe.httpStatus = d.httpStatus;
    const safeCodes = ['subscription_sharing_usage_limit_exceeded', 'subscription_sharing_user_not_eligible', 'subscription_sharing_usage_unavailable', 'subscription_sharing_unsupported_capability', 'subscription_sharing_route_not_supported', 'subscription_sharing_invalid_user', 'chatpass_v2_scope_not_authorized', 'chatpass_v2_invalid_authorization_context', 'subscription_sharing_user_unavailable'];
    if (d.providerCode && safeCodes.includes(d.providerCode)) safe.providerCode = d.providerCode;
    if (typeof d.providerRequestId === 'string' && /^req_[A-Za-z0-9_-]{1,124}$/.test(d.providerRequestId)) safe.providerRequestId = d.providerRequestId;
    return Object.keys(safe).length ? safe : undefined;
}
function callDiagnostic(call: ReviewCoverage) {
    const d = safeCallDiagnostics(call);
    if (!d) return '';
    const parts = [d.httpStatus ? `HTTP ${d.httpStatus}` : '', d.providerCode, d.providerRequestId ? `Request ${d.providerRequestId}` : ''].filter(Boolean);
    return `Diagnostic: ${parts.join(' · ')}`;
}
/** Display-only trim of surrounding text so one diff reads as one line. The exact patch is in its details. */
function trimmed(before: string, after: string, limit: number) {
    let b = [...before], a = [...after], cutBefore = false, cutAfter = false;
    if (b.length > limit) { b = b.slice(-limit); const space = b.findIndex(c => /\s/.test(c)); if (space >= 0 && space < b.length - 1) b = b.slice(space + 1); cutBefore = true; }
    if (a.length > limit) { a = a.slice(0, limit); const space = a.map(c => /\s/.test(c)).lastIndexOf(true); if (space > 0) a = a.slice(0, space); cutAfter = true; }
    return {before: b.join(''), after: a.join(''), cutBefore, cutAfter};
}
export function createReviewPanel(core: LocalCore, hooks: Hooks) {
    const element = el('section', '', 'heinlein-review-panel');
    element.hidden = true;
    element.setAttribute('aria-label', 'Heinlein Review');
    if (hooks.headerTabs) {element.classList.add('heinlein-integrated'); element.setAttribute('role',hooks.rail?'region':'dialog'); if(!hooks.rail)element.setAttribute('aria-modal','true');}
    // Reuse the guarded card, rather than maintaining a second decision implementation.
    const suggestionDialog = el('dialog', '', 'review-suggestion-dialog');
    suggestionDialog.setAttribute('aria-label', 'Review suggestion');
    const dialogTitle = el('h2', 'Review suggestion');
    const dialogBody = el('div');
    const dialogClose = iconButton('Close suggestion', 'M3 3l8 8M11 3l-8 8', () => closeSuggestion(), 'review-suggestion-close');
    const dialogNavigation = el('nav', '', 'review-suggestion-navigation');
    dialogNavigation.setAttribute('aria-label', 'Suggestion navigation');
    const dialogPrevious = button('Previous', () => navigateSuggestion(-1));
    const dialogNext = button('Next', () => navigateSuggestion(1));
    const dialogPosition = el('p', '', 'review-suggestion-position');
    dialogPosition.setAttribute('role', 'status');
    dialogPosition.setAttribute('aria-live', 'polite');
    dialogNavigation.append(dialogPrevious, dialogPosition, dialogNext);
    const dialogMessage = el('p', '', 'review-suggestion-message');
    dialogMessage.hidden = true;
    dialogMessage.setAttribute('aria-live', 'polite');
    const dialogHead = el('header', '', 'review-suggestion-head');
    dialogHead.append(dialogTitle, dialogClose);
    dialogBody.className = 'review-suggestion-body';
    // One scroll surface holding the controls, so the caret can sit outside it and keyboard users can always reach the scroll.
    const dialogSurface = el('div', '', 'review-suggestion-surface');
    dialogSurface.append(dialogHead, dialogBody, dialogMessage, dialogNavigation);
    suggestionDialog.append(dialogSurface);
    // A press on the backdrop (the dialog box itself, outside its content) closes it like Close does.
    suggestionDialog.addEventListener('click', event => { if (event.target === suggestionDialog && !busy && suggestionOutside(event)) closeSuggestion(); });
    const suggestionOutside = (event: MouseEvent) => { const r = suggestionDialog.getBoundingClientRect(); return event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom; };
    let placeFrame = 0;
    let placedScroller: HTMLElement | null = null;
    const activeIds = () => dialogCard ? suggestionIds(dialogCard) : [];
    // Emphasis for the open card's highlights is a stylesheet rule keyed by id, not an editor change: CodeMirror
    // redraws keep it, the chip's DOM node is never replaced (so focus returns to it), and nothing reflows.
    const activeStyle = el('style');
    activeStyle.dataset.reviewActive = '';
    const quote = (id: string) => `"${id.replace(/["\\\n]/g, c => c === '\n' ? '\\a ' : `\\${c}`)}"`;
    function markActive(on: boolean) {
        const ids = on ? activeIds() : [];
        if (!ids.length) { activeStyle.remove(); activeStyle.textContent = ''; return; }
        const marks = ids.map(id => `.cm-content .cm-review-mark[data-review-id=${quote(id)}]`).join(', ');
        const points = ids.map(id => `.cm-content .cm-review-point[data-review-id=${quote(id)}]::after`).join(', ');
        const rules = `${marks} { background: color-mix(in srgb, var(--accent, var(--fg)) 22%, var(--surface)); box-shadow: 0 0 0 2px var(--accent, var(--fg)); }\n`
            + `${points} { background: var(--accent, var(--fg)); box-shadow: 0 0 0 2px color-mix(in srgb, var(--accent, var(--fg)) 30%, transparent); }\n`
            + `@media (prefers-reduced-motion: no-preference) { ${marks} { animation: review-mark-pulse .5s ease-out 1; } }`;
        if (activeStyle.textContent !== rules) activeStyle.textContent = rules;
        if (!activeStyle.isConnected) document.head.append(activeStyle);
    }
    /** Floats the card beside its highlight. Only the card moves; the manuscript is never reflowed. */
    function placeDialog() {
        placeFrame = 0;
        if (!suggestionDialog.open) return;
        const id = activeIds()[0];
        const anchor = id ? hooks.anchorFor?.(id) ?? null : null;
        const style = suggestionDialog.style;
        // Natural height: the surface scrolls inside the card, so the card's own height is already capped.
        const natural = dialogSurface.scrollHeight + 2;
        const placement = placeSuggestion(anchor, {width: innerWidth, height: innerHeight}, natural);
        suggestionDialog.dataset.placement = placement.kind;
        if (placement.kind === 'sheet') {
            for (const key of ['left', 'top', 'width', 'max-height', '--arrow-x']) style.removeProperty(key);
            if (placement.maxHeight) style.maxHeight = `${placement.maxHeight}px`;
        }
        else {
            style.left = `${placement.left}px`; style.top = `${placement.top}px`; style.width = `${placement.width}px`;
            style.maxHeight = `${placement.maxHeight}px`; style.setProperty('--arrow-x', `${placement.arrowX}px`);
        }
        // Pinned title and navigation only when they leave real room to read; at large text in a small card everything scrolls together.
        const available = placement.kind === 'sheet' ? placement.maxHeight ?? innerHeight * .78 : placement.maxHeight;
        suggestionDialog.toggleAttribute('data-pinned', available >= 3 * (dialogHead.offsetHeight + dialogNavigation.offsetHeight));
        markActive(true);
    }
    const schedulePlace = () => { if (!placeFrame && typeof requestAnimationFrame === 'function') placeFrame = requestAnimationFrame(placeDialog); };
    function followAnchor(on: boolean) {
        placedScroller?.removeEventListener('scroll', schedulePlace);
        removeEventListener('resize', schedulePlace);
        placedScroller = null;
        if (placeFrame) { cancelAnimationFrame(placeFrame); placeFrame = 0; }
        if (!on) return;
        placedScroller = hooks.suggestionScroller?.() ?? null;
        placedScroller?.addEventListener('scroll', schedulePlace, {passive: true});
        addEventListener('resize', schedulePlace, {passive: true});
    }
    /** Brings the card's highlight into view, then anchors to it once the editor has scrolled. */
    function anchorDialog(reveal: boolean) {
        const id = activeIds()[0];
        if (reveal && id) hooks.revealSuggestion?.(id);
        placeDialog();
        schedulePlace();
    }
    let dialogCards: HTMLElement[] = [];
    let dialogIndex = -1;
    let dialogCard: HTMLElement | null = null;
    let dialogSlot: Comment | null = null;
    let dialogReturn: HTMLElement | null = null;
    let dialogSelection: Range | null = null;
    function restoreSuggestionCard() {
        if (!dialogCard) return;
        const card = dialogCard;
        dialogCard = null;
        card.querySelectorAll('h4').forEach(n => n.removeAttribute('aria-level'));
        dialogSlot?.replaceWith(card);
        dialogSlot = null;
        card.querySelectorAll<HTMLButtonElement>('button[data-edit-action="reject"]').forEach(n => { if (n.textContent === 'Reject') n.textContent = 'Keep mine'; });
    }
    function closeSuggestion() {
        if (!dialogCard && !suggestionDialog.open) return;
        restoreSuggestionCard();
        dialogCards = []; dialogIndex = -1;
        followAnchor(false); markActive(false);
        if (suggestionDialog.open) suggestionDialog.close();
        suggestionDialog.remove();
        if (dialogReturn?.isConnected && !dialogReturn.classList.contains('cm-content')) dialogReturn.focus({preventScroll: true});
        else hooks.focusEditor();
        if (dialogSelection?.startContainer.isConnected && dialogSelection.endContainer.isConnected) {
            const selection = document.getSelection();
            selection?.removeAllRanges(); selection?.addRange(dialogSelection);
        }
        if (dialogReturn?.isConnected && dialogReturn.hasAttribute('data-review-id')) dialogReturn.focus({preventScroll: true});
        dialogSelection = null;
        dialogReturn = null;
    }
    function showSuggestionCard(index: number) {
        restoreSuggestionCard();
        dialogIndex = index;
        const box = dialogCards[index];
        dialogSlot = document.createComment('suggestion card');
        box.before(dialogSlot);
        dialogCard = box;
        box.querySelectorAll('h4').forEach(n => n.setAttribute('aria-level', '3'));
        dialogBody.replaceChildren(box);
        box.querySelectorAll<HTMLButtonElement>('button[data-edit-action="reject"]').forEach(n => { if (n.textContent === 'Keep mine') n.textContent = 'Reject'; });
        dialogMessage.hidden = true;
        dialogPosition.textContent = `Suggestion ${index + 1} of ${dialogCards.length}`;
        dialogPrevious.disabled = busy || pending !== null || index === 0;
        dialogNext.disabled = busy || pending !== null || index === dialogCards.length - 1;
        update();
        if (suggestionDialog.open) anchorDialog(true);
    }
    function navigateSuggestion(direction: 1 | -1) {
        const index = dialogIndex + direction;
        if (busy || pending || index < 0 || index >= dialogCards.length) return;
        const trigger = direction > 0 ? dialogNext : dialogPrevious;
        showSuggestionCard(index);
        // Keep keyboard focus on navigation; reaching an end focuses the remaining direction.
        (trigger.disabled ? direction > 0 ? dialogPrevious : dialogNext : trigger).focus({preventScroll: true});
    }
    const suggestionIds = (card: HTMLElement) => card.dataset.findingId ? [card.dataset.findingId] : [...card.querySelectorAll<HTMLElement>('[data-finding-id]')].map(node => node.dataset.findingId!);
    function pendingSuggestionCards() {
        // Resolve each card once. Sorting must not repeatedly scan the review or its DOM.
        const pendingById = new Map(result?.edits.filter(waiting).map(edit => [edit.id, edit]));
        const order = new Map(scope?.snapshots.map((source, index) => [source.path, index]));
        const rank = (edit: ReviewEdit) => order.get(edit.path) ?? Number.MAX_SAFE_INTEGER;
        const cards: {card: HTMLElement; edit: ReviewEdit}[] = [];
        for (const card of edits.querySelectorAll<HTMLElement>('.review-card')) {
            const edit = suggestionIds(card).map(id => pendingById.get(id)).find(value => value !== undefined);
            if (edit) cards.push({card, edit});
        }
        cards.sort(({edit: a}, {edit: b}) => rank(a) - rank(b) || a.path.localeCompare(b.path) || a.fromUtf8 - b.fromUtf8);
        return cards.map(entry => entry.card);
    }
    function resumeSuggestion(preferredIds: string[], note?: string, warning = false, focusAccept = false) {
        if (!suggestionDialog.open) return false;
        restoreSuggestionCard();
        dialogCards = pendingSuggestionCards();
        if (dialogCards.length) {
            const index = preferredIds.map(id => dialogCards.findIndex(card => suggestionIds(card).includes(id))).find(index => index >= 0) ?? 0;
            showSuggestionCard(index);
            const target = focusAccept ? dialogCard?.querySelector<HTMLElement>('button[data-edit-action="accept"]:not(:disabled)') : null;
            (target ?? dialogCard?.querySelector<HTMLElement>('h4') ?? dialogClose).focus({preventScroll: true});
            dialogCard?.scrollIntoView?.({block: 'nearest'});
        } else {
            restoreSuggestionCard();
            dialogIndex = -1;
            dialogBody.replaceChildren(el('p', 'All suggestions decided. Close to return to your manuscript.'));
            dialogPosition.textContent = 'All suggestions decided';
            dialogPrevious.disabled = dialogNext.disabled = true;
            dialogClose.focus({preventScroll: true});
            placeDialog();
        }
        dialogMessage.textContent = note ?? '';
        dialogMessage.hidden = !note;
        dialogMessage.setAttribute('aria-live', warning ? 'assertive' : 'polite');
        if (note) say(note, warning ? 'warning' : 'note');
        return true;
    }
    suggestionDialog.addEventListener('cancel', event => { event.preventDefault(); if (!busy) closeSuggestion(); });
    let suspended = false;
    let scope: ReviewScope | null = null;
    let recaptureLibrary: (() => Promise<CapturedLibraryScope>) | null = null;
    let result: ReviewResult | null = null;
    // Display hint only. Native continuation independently validates and consumes its proof.
    let authenticationProof: {reviewId:string;generation:number;revision?:number} | null = null;
    const authenticationFailed = () => Boolean(result?.workflow?.coverage.some(c => c.status === 'failed' && c.error === 'authentication'));
    const authenticationRecovered = () => Boolean(authenticationProof && authenticationProof.reviewId === result?.reviewId && authenticationProof.revision === result?.revision && authenticationProof.generation === config?.generation && config?.activeAccountId === result?.workflow?.accountId && config?.model === result?.model);
    let marksInvalidatedByTyping = false;
    let config: QuestionStatus | null = null;
    // ChatGPT wording is unchanged; Claude wording appears only while Claude answers.
    const claudeActive = () => config?.provider === 'anthropic';
    const who = () => claudeActive() ? 'Claude' : 'ChatGPT';
    const companyFor = (model: string) => model.startsWith('claude-') ? 'Anthropic (Claude)' : 'OpenAI';
    let generation = 0;
    let pending: string | null = null;
    let busy = false;
    let automaticRunning = false;
    let recoveringStartup = false;
    // Reopening a panel or switching back never creates a startup retry loop.
    const recoveredJobs = new Set<string>();
    let disposed = false;
    const background = createReviewActivity(() => show());
    let checking = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const workflowMode = Boolean(core.reviewDefinitions && core.previewReview);
    let definitions: ReviewerDefinition[] = [];
    let customReviewers: CustomReviewer[] = [];
    let editing: CustomReviewer | null = null;
    let reviewerIds = ['contextual'];
    let selectedPaths = new Set<string>();
    let useSelection = false;
    let contextNote = '';
    let noteOpen = false;
    let preparedRequest: ReviewRequest | null = null;
    let coverage: ReviewCoverage[] = [];
    let editGeneration = 0;
    let savedRecords: ReviewResult[] = [];
    let shownReview: string | null = null;
    let historyOpen: boolean | null = null;
    // Results replace setup once a review is shown; "Start a new review" brings setup back without discarding it.
    let view: 'setup' | 'results' = 'setup';
    let libraryEntry: HTMLElement | null = null;
    const receipts = new Map<string, string>();
    const uid = Math.random().toString(36).slice(2, 8);

    // Header: the shared Heinlein header when this panel sits in the Heinlein pane; a minimal local row otherwise.
    const chip = el('button');
    chip.onclick = hooks.openConnection;
    const head = hooks.headerTabs ? createHeinleinHeader({tabs: hooks.headerTabs, status: chip, close: () => {tuck();hooks.closePane?.();}}) : el('header', '', 'heinlein-head');
    if (!hooks.headerTabs) head.append(el('h2', 'Heinlein'), iconButton('Close Heinlein', 'M3 3l8 8M11 3l-8 8', () => tuck(), 'heinlein-close'));
    const title = head.querySelector('h2')!;
    title.tabIndex = -1;
    // Results strip: a visible new-review action, progress, stepping and the overflow menu.
    const strip = el('div', '', 'review-strip');
    strip.hidden = true;
    const progressBox = el('div', '', 'review-progress-box'), progress = el('p', '', 'review-progress'), bar = el('div', '', 'review-bar'), barFill = el('div', '', 'review-bar-fill');
    bar.setAttribute('aria-hidden', 'true');
    bar.append(barFill);
    progressBox.append(progress, bar);
    const previous = iconButton('Previous suggestion', 'M8.5 3L4.5 7l4 4', () => step(-1), 'review-step');
    const next = iconButton('Next suggestion', 'M5.5 3l4 4-4 4', () => step(1), 'review-step');
    const counter = el('span', '', 'review-counter');
    const more = iconButton('More review actions', 'M3 7h.01M7 7h.01M11 7h.01', () => toggleMenu(), 'review-more');
    more.setAttribute('aria-expanded', 'false');
    more.setAttribute('aria-controls', `review-more-${uid}`);
    const stepper = el('div', '', 'review-stepper');
    stepper.append(previous, counter, next, more);
    strip.append(progressBox, stepper);

    // One live line for announcements and decision notes.
    const status = el('p', '', 'review-status');
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');
    function say(text: string, kind: 'note' | 'warning' | '' = '') { if (/captured source or context changed/i.test(text)) recoveryNeeded = true; status.textContent = text; status.className = `review-status${kind ? ' review-decision-note' : ''}${kind === 'warning' ? ' review-status-warning' : ''}`; }

    let recoveryNeeded = false;
    const recovery = el('section', '', 'review-recovery-actions');
    recovery.hidden = true;
    recovery.setAttribute('aria-label', 'Review recovery');
    const recoveryHelp = el('p', 'Repair captures current text for a fresh review; completed results stay saved. Discard removes only this saved review and its unapplied suggestions. Applied manuscript changes remain.');
    const repairReview = button('Repair review', () => { void startFreshReview(); });
    const discardSaved = button('Discard saved review', () => { discardConfirmation.hidden = false; confirmDiscard.focus(); });
    const discardConfirmation = el('div');
    discardConfirmation.hidden = true;
    const confirmDiscard = button('Confirm discard saved review', () => { void discardSavedReview(); });
    const keepSaved = button('Keep saved review', () => { discardConfirmation.hidden = true; discardSaved.focus(); });
    discardConfirmation.append(el('p', 'Permanently discard this saved review? Your manuscript will be preserved.'), confirmDiscard, keepSaved);
    recovery.append(recoveryHelp, repairReview, discardSaved, discardConfirmation);

    const activity = el('div', '', 'review-activity');
    activity.hidden = true;
    activity.tabIndex = -1;
    activity.setAttribute('role', 'group');
    activity.setAttribute('aria-label', 'Live review progress');
    const callProgress = el('progress');
    callProgress.setAttribute('aria-label', 'Review calls completed');
    const activityDetail = el('p');
    // Byte counts update visually; the existing polite status announces phase changes only.
    activityDetail.setAttribute('aria-live', 'off');
    activity.append(callProgress, activityDetail);
    let activityPhase = '';

    const body = el('div', '', 'review-body');

    // Overflow menu, in flow at the top of the body so enlarged text can still scroll it.
    const menu = el('section', '', 'review-more-menu');
    menu.id = `review-more-${uid}`;
    menu.setAttribute('aria-label', 'More review actions');
    menu.hidden = true;
    const refreshReview = button('Refresh review', () => { void refreshResult(); });
    const json = el('details', '', 'review-json');
    json.append(el('summary', 'Versioned review JSON'));
    const blob = el('pre', '', 'question-text');
    blob.tabIndex = 0;
    json.append(blob);
    const historyHost = el('div'), aboutHost = el('div');
    const markHelp = el('details', '', 'review-mark-help');
    markHelp.append(el('summary', 'How to read and open the marks'), el('p', `A solid underline is a change, a line through is a removal, a wavy underline is competing alternatives and a small bar is an insertion. Click one to open it here, or use ${formatKeys('⌘⌥]')} and ${formatKeys('⌘⌥[')} to move between them and ${formatKeys('⌘⌥O')} to open one. Marks never apply or choose anything.`));
    const startNew = button('Start a new review', () => { void startFreshReview(); });
    const discard = button('Discard review', () => { clear(); hooks.focusEditor(); });
    strip.prepend(startNew);
    menu.append(refreshReview, json, historyHost, aboutHost, markHelp, discard);

    // Setup.
    const setupView = el('div', '', 'review-setup-view');
    const scopeSet = el('fieldset', '', 'review-scope');
    const scopeCards = el('div', '', 'review-scope-cards'), targets = el('div', '', 'review-targets');
    scopeSet.append(el('legend', 'What to review', 'review-label'), scopeCards, targets);
    const setup = el('div', '', 'review-setup');
    const send = el('div', '', 'review-send');
    const sendLine = el('div', '', 'review-send-line'), sendSummary = el('p', '', 'review-send-summary');
    const preview = el('details', '', 'review-preview');
    preview.append(el('summary', 'Preview text'));
    const sources = el('div', '', 'review-sources'), batchPreview = el('div', '', 'review-batch-preview');
    preview.append(batchPreview, sources);
    sendLine.append(sendSummary, preview);
    const sendNote = el('p', '', 'review-send-note'), limit = el('p', '', 'drafting-warning review-limit');
    limit.hidden = true;
    limit.setAttribute('aria-live', 'polite');
    send.append(sendLine, sendNote, limit);
    const saved = el('div', '', 'review-saved');
    const reload = button('Reload saved reviews', () => { void savedReviews(); }, 'review-reload');
    reload.hidden = !core.listReviews;
    const savedSection = el('section', '', 'review-saved-section');
    savedSection.setAttribute('aria-label', 'Earlier reviews');
    savedSection.hidden = true;
    savedSection.append(el('h3', 'Earlier reviews', 'review-label'), saved, reload);
    setupView.append(scopeSet, setup, send, savedSection);

    // Results.
    const resultsView = el('div', '', 'review-results');
    resultsView.hidden = true;
    const edits = el('div', '', 'review-edits');
    const continueBatch = button('Continue next reviewer batch', () => { void submit(true); });
    continueBatch.hidden = true;
    const continueNote = el('p', 'Continue sends the next selected calls to OpenAI through your selected account and model. Plan usage may count. Finish the remaining batches before applying suggestions; changed source needs a fresh review.', 'review-guidance');
    continueNote.hidden = true;
    const resultActions = el('div', '', 'review-result-actions');
    const reconnectReview = button('Reconnect ChatGPT for this review', () => { void reauthenticate(); });
    reconnectReview.hidden = true;
    resultActions.append(continueNote, reconnectReview, continueBatch);
    resultsView.append(edits, resultActions);
    const packet = hooks.packetProject && hooks.respondToPacket ? reviewPacket(hooks.packetProject, hooks.respondToPacket) : null;
    body.append(recovery, menu);
    if (packet) body.append(packet.root);
    body.append(setupView, resultsView);

    // Footer, pinned: the one primary action and its context, or the marks legend.
    const footer = el('footer', '', 'review-footer');
    const connection = el('p', '', 'review-connection'), connectionText = el('span');
    const connect = button('Connect ChatGPT', hooks.openConnection, 'review-connect');
    connection.append(connectionText, connect);
    const run = button('Run review', () => { if (workflowMode && !preparedRequest) void prepareBatch(); else void runReview(); }, 'review-run');
    const retry = button('Retry review', () => { void submit(); });
    retry.hidden = true;
    const cancel = button('Cancel review', () => { cancelRequest(); say('Review canceled locally. Already-sent text cannot be recalled and usage may count. Your manuscript was not changed.'); update(); });
    const footActions = el('div', '', 'review-foot-actions');
    footActions.append(run, retry, cancel);
    const advisory = el('p', 'Advisory. Nothing in your text changes until you accept a suggestion.', 'review-advisory');
    const markStatus = el('div', '', 'review-mark-status'), legend = el('p', '', 'review-legend'), markNote = el('p', '', 'review-mark-note');
    const swatch = (cls: string, text: string) => { const s = el('span', '', 'review-legend-item'); s.append(el('span', '', `review-swatch ${cls}`), document.createTextNode(text)); return s; };
    legend.append(swatch('review-swatch-change', 'change'), swatch('review-swatch-alt', 'alternatives'), el('kbd', `${formatKeys('⌘⌥]')} next`));
    markNote.hidden = true;
    markStatus.append(legend, markNote);
    markStatus.hidden = true;
    footer.append(connection, footActions, advisory, markStatus);
    // Read-only stage indicator: where the writer is between asking and deciding. It never navigates.
    const stages = createStageStrip();
    function updateStages() {
        // Competing alternatives are one decision, so count cards rather than raw edits.
        const open = countDecisions(result?.edits ?? [], waiting).open;
        const now = stageOf({running: Boolean(pending || busy || automaticRunning), hasResult: Boolean(result) && view === 'results', waiting: open});
        stages.set(now, now === 'decide' ? `${open} waiting` : '');
    }
    element.append(head, stages.element, strip, status, activity, body, footer);

    element.addEventListener('keydown', event => { if (event.key === 'Escape' && !event.isComposing) {
        event.preventDefault();
        event.stopPropagation();
        if (!menu.hidden && (menu.contains(document.activeElement) || document.activeElement === more)) { toggleMenu(false); more.focus(); return; }
        if (hooks.headerTabs) {hide();hooks.closePane?.();} else clear();
        hooks.focusEditor();
    }
    if (hooks.headerTabs && !hooks.rail && event.key === 'Tab') {
      const controls=[...element.querySelectorAll<HTMLElement>('button,summary,input,select,textarea,[tabindex="0"]')].filter(n=>!n.closest('[hidden]')&&!n.matches(':disabled')&&n.getClientRects().length&&!n.closest('details:not([open]) :not(summary)'));
      if (event.shiftKey && document.activeElement===controls[0]) {event.preventDefault();controls.at(-1)?.focus();}
      else if (!event.shiftKey && document.activeElement===controls.at(-1)) {event.preventDefault();controls[0]?.focus();}
    } });
    function toggleMenu(open = menu.hidden) {
        menu.hidden = !open;
        more.setAttribute('aria-expanded', String(open));
        if (open) { body.scrollTop = 0; menu.querySelector<HTMLElement>('button:not(:disabled),summary')?.focus(); }
    }
    function firstSetupControl() { return [...setupView.querySelectorAll<HTMLElement>('input:not(:disabled),button:not(:disabled)')].find(control => !control.closest('[hidden]') && !control.closest('details:not([open])')); }
    function live(token: number) { return !disposed && (!element.hidden || suspended || recoveringStartup) && token === generation; }
    function included() { return scope ? scope.snapshots.filter(s => !workflowMode || selectedPaths.has(s.path) || !scope!.contextPaths || scope!.contextPaths.includes(s.path)) : []; }
    function scopeProblem() {
        if (!scope)
            return 'Open an editable source file or a mapped assembled chapter.';
        if (workflowMode) {
            if (!reviewerIds.length) return 'Choose at least one available reviewer before previewing this new review.';
            const total = scope.snapshots.reduce((n, s) => n + bytes(s.source), 0) + bytes(contextNote);
            if (!selectedPaths.size)
                return 'Choose at least one editable source. Unchecked sources are read-only context.';
            if (scope.contextPaths) {
                const contextBytes = scope.snapshots.filter(s => scope!.contextPaths!.includes(s.path)).reduce((n, s) => n + bytes(s.source), 0);
                const largestTarget = Math.max(0, ...scope.snapshots.filter(s => selectedPaths.has(s.path)).map(s => bytes(s.source)));
                if (contextBytes + largestTarget + bytes(contextNote) + 1000 > 200000)
                    return 'The complete context and target are too large for one request. Choose fewer or shorter scenes.';
            }
            if (total > 1024 * 1024 || scope.snapshots.length > 128 || bytes(contextNote) > 4000)
                return 'Choose at most 1 MiB of source and read-only context, plus at most 4,000 UTF-8 bytes of author notes within that scope. Nothing is truncated.';
            return null;
        }
        if (!scope.snapshots.length || scope.snapshots.length > 16 || scope.snapshots.reduce((n, s) => n + bytes(s.source), 0) > 200000)
            return 'This review exceeds 16 scenes or 200,000 UTF-8 bytes (about 33,000 words). Open a smaller source scene. Nothing was sent.';
        if (new Set(scope.snapshots.map(s => s.path)).size !== scope.snapshots.length)
            return 'This scope repeats a source scene. Open that source scene to review it.';
        return null;
    }
    function ready() { const c = config; if (!c)
        return false; const account = c.accounts.find(a => a.id === c.activeAccountId); return Boolean(c.configured && !c.usageLimited && !c.signInPending && account?.signedIn && account.planEnabled && c.model && c.model === c.selectedModel && c.models.some(m => m.slug === c.model) && Number.isSafeInteger(c.generation)); }
    function sendText() {
        if (!scope) return '';
        const shown = included(), editable = workflowMode ? shown.filter(s => selectedPaths.has(s.path)) : shown, context = shown.length - editable.length;
        const what = scope.contextPaths ? plural(editable.length, 'sheet') : scope.scope === 'scene' && shown.length === 1 ? '1 scene' : plural(editable.length, 'scene');
        const total = shown.reduce((n, s) => n + bytes(s.source), 0) + (workflowMode ? bytes(contextNote) : 0);
        const calls = !workflowMode ? '1 call' : preparedRequest ? `${plural(Math.min(8, coverage.length), 'call')}${coverage.length > 8 ? ` of ${coverage.length}` : ''}` : plural(reviewerIds.length, 'reviewer');
        // Plain words: what is sent and how many reviewers read it. Byte counts stay in Preview text.
        return `Sends ${what}${context ? ` + ${context} context` : ''}${workflowMode ? ` · ${calls}` : ''}`;
    }
    let sourceSignature = '';
    function update() {
        const signature = scope && workflowMode ? JSON.stringify([...selectedPaths, '|', ...included().map(s => s.path)]) : '';
        if (scope && workflowMode && signature !== sourceSignature) {
            sourceSignature = signature;
            sources.replaceChildren();
            for (const snapshot of included()) {
                const roles = [scope.contextPaths?.includes(snapshot.path) || !selectedPaths.has(snapshot.path) ? 'context' : '', selectedPaths.has(snapshot.path) ? 'revision target' : ''].filter(Boolean).join(' and ');
                const text = el('pre', snapshot.source, 'question-text');
                text.tabIndex = 0;
                sources.append(el('h3', `${snapshot.path} · ${roles}`), text);
            }
        }
        const problem = scopeProblem();
        const showingResults = Boolean(result) && view === 'results';
        setupView.hidden = showingResults;
        resultsView.hidden = !showingResults;
        strip.hidden = !showingResults;
        updateStages();
        if (!showingResults) toggleMenu(false);
        connection.hidden = showingResults || checking || ready() || !core.requestReview;
        connection.dataset.state = checking ? 'checking' : ready() ? 'ready' : 'problem';
        connectionText.textContent = config?.message ?? 'The connection could not be checked.';
        connect.textContent = claudeActive() ? 'Open Claude settings' : 'Connect ChatGPT';
        if (hooks.headerTabs && authenticationFailed() && !authenticationRecovered()) setHeinleinStatus(chip, 'attention', 'Review needs reconnection', who());
        else if (hooks.headerTabs) setHeinleinStatus(chip, checking ? 'checking' : ready() ? 'ready' : 'attention', checking ? 'Checking connection' : ready() ? `Ready · ${config!.model}` : config?.usageLimited ? 'Usage limited' : 'Not connected', who());
        run.hidden = showingResults;
        advisory.hidden = showingResults;
        markStatus.hidden = !showingResults || markStatus.dataset.marked === undefined || !result!.edits.some(waiting);
        sendSummary.textContent = sendText();
        sendNote.textContent = `${ready() ? `To ${who()} · ${config!.model}. ` : ''}Text captured now. Later typing isn’t added.`;
        limit.hidden = !problem || !scope;
        limit.textContent = problem ?? '';
        const previewing = workflowMode && !preparedRequest;
        run.textContent = previewing ? 'Preview review' : 'Run review';
        run.disabled = previewing ? Boolean(problem || pending || busy || automaticRunning || checking || !definitions.length) : Boolean(problem || pending || busy || automaticRunning || checking || !ready() || !core.requestReview);
        retry.disabled = Boolean(problem || pending || busy || automaticRunning || checking || !ready() || !core.requestReview || (workflowMode && !preparedRequest));
        const interruptedChunks = result?.workflow?.coverage.some(c => c.status === 'running' || c.status === 'cancelled');
        const failedChunks = result?.workflow?.coverage.some(c => c.status === 'failed' && manuallyRetryableCall(c.error));
        const authFailed = authenticationFailed(), authRecovered = authenticationRecovered();
        reconnectReview.hidden = !authFailed || authRecovered || !core.reauthenticateReview;
        reconnectReview.disabled = Boolean(pending || busy || automaticRunning || checking);
        continueBatch.textContent = authFailed && authRecovered ? 'Retry after reconnecting' : failedChunks ? 'Retry failed chunks' : interruptedChunks ? 'Resume interrupted chunks' : 'Continue next reviewer batch';
        continueBatch.hidden = (authFailed && !authRecovered) || automaticRunning || !core.continueReview || !result?.workflow?.coverage.some(c => (authFailed && authRecovered && c.error === 'authentication') || ((c.status === 'queued' || c.status === 'notRun') && c.error !== 'findingLimit') || c.status === 'running' || c.status === 'cancelled' || (c.status === 'failed' && manuallyRetryableCall(c.error)));
        continueNote.textContent = authFailed ? (authRecovered ? 'Account reconnected. Retry sends only unfinished calls, keeping completed assessments, suggestions and decisions. Additional plan usage may count. Your manuscript stays unchanged.' : core.reauthenticateReview ? 'Reconnect the same ChatGPT account in your browser to authorize a retry. Rechecking setup alone does not recover this failure. Reconnecting sends no review calls; choose Retry afterward. Completed results are kept.' : 'This review needs same-account reauthentication. Update Heinlein Studio to recover it without repeating completed calls.') : failedChunks || interruptedChunks ? 'Retry sends only failed chunks and remaining calls, keeping completed results and decisions. Invalid responses need another explicit retry; only connection failures retry automatically, up to three attempts. Additional plan usage may count. If the source changed, choose Start a new review to capture the current text.' : 'Continue sends the next selected calls to OpenAI through your selected account and model. Plan usage may count. Finish the remaining batches before applying suggestions; changed source needs a fresh review.';
        if (!authFailed && claudeActive()) continueNote.textContent = 'Continue sends the next selected calls to Claude using your Anthropic API key and selected model. Usage is billed to your Anthropic account. Finish the remaining batches before applying suggestions; changed source needs a fresh review.';
        continueNote.hidden = !authFailed && continueBatch.hidden;
        continueBatch.disabled = Boolean(pending || busy || checking || !ready());
        setupView.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement | HTMLButtonElement>('input,select,textarea,button').forEach(e => e.disabled = Boolean(pending || busy || automaticRunning) || e.dataset.full === 'true');
        refreshReview.hidden = !result || !core.getReview;
        refreshReview.disabled = Boolean(busy || pending || automaticRunning);
        saved.querySelectorAll<HTMLButtonElement>('button').forEach(button => button.disabled = Boolean(busy || pending || automaticRunning));
        recovery.hidden = !recoveryNeeded || view !== 'results' || !result;
        repairReview.disabled = discardSaved.disabled = confirmDiscard.disabled = keepSaved.disabled = Boolean(busy || pending || automaticRunning);
        discardSaved.hidden = !core.discardReview;
        startNew.disabled = discard.disabled = Boolean(busy || pending || automaticRunning);
        cancel.hidden = !pending && !automaticRunning;
        keepWriting.hidden = !pending;
        activity.hidden = !pending || !workflowMode;
        connect.disabled = Boolean(pending || busy);
        const blocked = result?.edits.some(waiting) ? hooks.unavailable(false) : null;
        for (const host of [edits, dialogBody]) host.querySelectorAll<HTMLElement>('[data-blocked]').forEach(n => { n.textContent = blocked ?? ''; n.hidden = !blocked; });
        for (const host of [edits, dialogBody]) host.querySelectorAll<HTMLButtonElement>('button[data-edit-action]').forEach(n => { n.disabled = Boolean(busy || pending || automaticRunning || (n.dataset.editAction === 'accept' && (blocked || n.dataset.unavailable === 'true'))); });
        for (const host of [edits, dialogBody]) host.querySelectorAll<HTMLInputElement>('input[type=radio]').forEach(n => { n.disabled = Boolean(busy || pending || automaticRunning); });
        for (const host of [edits, dialogBody]) host.querySelectorAll<HTMLElement>('[data-approve-reason]').forEach(n => { const why = n.dataset.approveReason ?? ''; n.textContent = why; n.hidden = !why; });
        dialogClose.disabled = Boolean(busy);
        dialogPrevious.disabled = Boolean(busy || pending || dialogIndex <= 0);
        dialogNext.disabled = Boolean(busy || pending || dialogIndex < 0 || dialogIndex >= dialogCards.length - 1);
        updateStrip();
        background.setVisible(!element.hidden && !element.classList.contains('review-tucked'));
    }
    function updateStrip() {
        // Competing alternatives for one span are one decision, matching the card counter and summary.
        const {total, decided} = countDecisions(result?.edits ?? [], waiting);
        progress.textContent = `${plural(total, 'suggestion')} · ${decided} decided`;
        barFill.style.width = `${total ? Math.round(decided / total * 100) : 0}%`;
        const cards = [...edits.querySelectorAll<HTMLElement>('.review-card')];
        const at = cards.findIndex(c => c.classList.contains('review-opened'));
        counter.textContent = cards.length ? `${at < 0 ? '–' : at + 1} / ${cards.length}` : '0 / 0';
        counter.setAttribute('aria-label', cards.length ? `${at < 0 ? 'No card opened' : `Card ${at + 1}`} of ${cards.length}` : 'No suggestions waiting');
        previous.disabled = next.disabled = !cards.length;
    }
    async function reauthenticate() {
        if (pending || busy || automaticRunning || !scope || !result?.workflow || !authenticationFailed() || !core.reauthenticateReview) return;
        const token = generation, repositoryId = scope.repositoryId, captured = result;
        authenticationProof = null;
        busy = true; update();
        say('Reconnect the same ChatGPT account in your browser. No review calls are sent.', 'warning');
        try {
            const answer = await core.reauthenticateReview(repositoryId, captured.reviewId, true);
            if (!live(token) || result?.reviewId !== captured.reviewId || scope?.repositoryId !== repositoryId) return;
            const retained = validate(answer.review, captured.requestId);
            if (retained.reviewId !== captured.reviewId || (retained.revision ?? 0) < (captured.revision ?? 0) || retained.model !== captured.model || retained.workflow?.accountId !== captured.workflow?.accountId ||
                !answer.status.configured || answer.status.activeAccountId !== captured.workflow?.accountId || answer.status.model !== captured.model || answer.status.signInPending) {
                throw new Error('The original review account and model were not reconnected. Saved results are unchanged.');
            }
            config = answer.status;
            result = retained;
            authenticationProof = {reviewId:retained.reviewId,generation:answer.status.generation,revision:retained.revision};
            say('Account reconnected. Choose Retry after reconnecting to resume unfinished calls. Completed results are kept.');
            render();
        } catch (error) {
            if (live(token)) { authenticationProof = null; say(message(error), 'warning'); }
        } finally {
            if (live(token)) { busy = false; update(); }
        }
    }
    async function configure() { if (checking)
        return; const token = generation; checking = true; update(); try {
        let next = await core.questionStatus?.();
        if (live(token) && next && core.restoreQuestionConnection && !next.usageLimited && !next.signInPending
          && next.models.length === 0 && next.selectedModel
          && next.accounts.some(account => account.id === next!.activeAccountId && account.signedIn && account.planEnabled)) {
            next = await core.restoreQuestionConnection();
        }
        if (live(token))
            config = next ?? null;
    }
    catch {
        if (live(token))
            say(`${who()} connection could not be checked. Choose ${claudeActive() ? 'Open Claude settings' : 'Connect ChatGPT'} to retry.`);
    }
    finally {
        if (live(token)) {
            checking = false;
            update();
        }
    } }
    function cancelRequest() { automaticRunning = false; recoveringStartup = false; const id = pending; if (id) background.cancel(id); pending = null; activity.hidden = true; clearTimeout(timer); generation++; checking = false; busy = false; if (id) {
        void core.cancelQuestion?.(id).catch(() => { });
        retry.hidden = Boolean(result?.workflow);
    } }
    function clear() { packet?.reset(); recoveryNeeded = false; discardConfirmation.hidden = true; closeSuggestion(); suspended=false; cancelRequest(); background.clear(); element.hidden = true; hooks.visibilityChanged?.(false); element.classList.remove('review-tucked'); scope = null; recaptureLibrary = null; result = null; authenticationProof = null; marksInvalidatedByTyping = false; config = null; savedRecords = []; shownReview = null; historyOpen = null; view = 'setup'; receipts.clear(); publishMarks(); saved.replaceChildren(); savedSection.hidden = true; edits.replaceChildren(); historyHost.replaceChildren(); aboutHost.replaceChildren(); sources.replaceChildren(); sourceSignature = ''; batchPreview.replaceChildren(); blob.textContent = ''; say(''); toggleMenu(false); update(); }
    function untuck() {
        if (element.classList.contains('review-tucked')) {
            element.classList.remove('review-tucked');
            hooks.announce?.('');
        }
    }
    // Keeps the review and any running request while giving the whole window back to writing.
    function tuck() {
        if (hooks.headerTabs) {hide(); hooks.focusEditor(); return;}
        element.classList.add('review-tucked');
        background.setVisible(false);
        const count = countDecisions(result?.edits ?? [], waiting).open;
        hooks.announce?.(`Heinlein Review stays open${count ? ` with ${count} ${count === 1 ? 'suggestion' : 'suggestions'} waiting` : ''}. Choose Heinlein Review to come back.`);
        hooks.focusEditor();
    }
    function validate(value: ReviewResult, requestId?: string) {
        if (value?.readingFeedback !== undefined) {
            if (!Array.isArray(value.readingFeedback) || value.readingFeedback.length > 385 || value.readingFeedback.some(item =>
                !item || typeof item.path !== 'string' || typeof item.reviewer !== 'string' || !item.feedback
                || (item.feedback.assessment !== undefined && (!item.feedback.assessment || [item.feedback.assessment.strengths, item.feedback.assessment.improvements].some(text => typeof text !== 'string' || !text.trim() || [...text].length > 2000)))
                || !Array.isArray(item.feedback.strengths) || !Array.isArray(item.feedback.improvements)
                || item.feedback.strengths.length > 32 || item.feedback.improvements.length > 32
                || [item.feedback.overview, ...item.feedback.strengths, ...item.feedback.improvements.map(point => typeof point === 'string' ? point : point?.text)].some(text => typeof text !== 'string' || !text.trim() || [...text].length > 2000)))
                throw new Error('Invalid reading feedback. Reload the saved review.');
            for (const entry of value.readingFeedback) for (const point of entry.feedback.improvements) {
                if (typeof point === 'string') {
                    if (requestId) throw new Error('An improvement point contains invalid diff references. Run the review again.');
                    continue;
                }
                if (!point || !Array.isArray(point.editIds) || point.editIds.length > 32
                    || (point.evidence !== undefined && (typeof point.evidence !== 'string' || !point.evidence.trim() || [...point.evidence].length > 2000))
                    || new Set(point.editIds).size !== point.editIds.length
                    || point.editIds.some(id => typeof id !== 'string' || !Array.isArray(value.edits) || !value.edits.some(edit => edit.id === id && edit.original !== edit.replacement)))
                    throw new Error('An improvement point contains invalid diff references. Run the review again.');
            }
        }
        if (value?.schemaVersion === 2) {
            if (!value.reviewId || !value.workflow || !Array.isArray(value.edits) || value.edits.length > 1024 || !Array.isArray(value.workflow.coverage) || value.workflow.coverage.length > 385 || (requestId && value.requestId !== requestId) || new Set(value.edits.map(e => e.id)).size !== value.edits.length)
                throw new Error('Invalid consolidated review. Reload the saved record.');
            for (const call of value.workflow.coverage) call.diagnostics = safeCallDiagnostics(call);
            for (const e of value.edits) {
                const source = value.workflow.sources.find(s => s.path === e.path && !s.readOnly);
                if (!source || !e.id || !Number.isSafeInteger(e.fromUtf8) || !Number.isSafeInteger(e.toUtf8) || e.fromUtf8 < 0 || e.toUtf8 < e.fromUtf8 || !['pending', 'prepared', 'accepted', 'rejected', 'supersededByAuthorChoice', 'blockedByAppliedDecision'].includes(e.status) || ![e.original, e.replacement, e.reason, e.patch].every(s => typeof s === 'string') || bytes(e.original) > 4000 || bytes(e.replacement) > 4000 || (e.fromUtf8 === e.toUtf8 && (!e.replacement || e.original)))
                    throw new Error('Invalid prepared review patch. It was ignored.');
            }
            return value;
        }
        if (!value || value.schemaVersion !== 1 || !value.reviewId || (requestId && value.requestId !== requestId) || value.scope !== scope?.scope || !Array.isArray(value.edits) || value.edits.length > 32 || new Set(value.edits.map(e => e.id)).size !== value.edits.length)
            throw new Error('The review response did not match this request. It was ignored.');
        const ranges = new Map<string, {
            from: number;
            to: number;
        }[]>();
        for (const edit of value.edits) {
            if (!edit.id || !scope?.snapshots.some(s => s.path === edit.path) || !['proofreader', 'editor'].includes(edit.role) || !['pending', 'prepared', 'accepted', 'rejected'].includes(edit.status) || ![edit.original, edit.replacement, edit.reason].every(s => typeof s === 'string') || !Number.isSafeInteger(edit.fromUtf8) || !Number.isSafeInteger(edit.toUtf8) || edit.fromUtf8 < 0 || edit.toUtf8 <= edit.fromUtf8)
                throw new Error('The review contained an invalid or out-of-scope edit. It was ignored.');
            const source = new TextEncoder().encode(scope!.snapshots.find(s => s.path === edit.path)!.source);
            let original: string;
            try {
                original = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(source.slice(edit.fromUtf8, edit.toUtf8));
            }
            catch {
                throw new Error('The review split a source character. It was ignored.');
            }
            const prior = ranges.get(edit.path) ?? [];
            if (edit.toUtf8 > source.length || original !== edit.original || prior.some(r => edit.fromUtf8 < r.to && edit.toUtf8 > r.from))
                throw new Error('The review contained an invalid or overlapping target. It was ignored.');
            prior.push({ from: edit.fromUtf8, to: edit.toUtf8 });
            ranges.set(edit.path, prior);
        }
        return value;
    }
    function addNoteActions(parent: HTMLElement, note: string, path: string, edit?: ReviewEdit) {
        const shown = result, within = scope, respond = hooks.respondToNote;
        if (!respond || !shown || !within || edit?.sourceStale || (edit && !waiting(edit))) return;
        const target = edit?.original ? edit : undefined;
        const baselineHash = (p: string) => shown.workflow?.sources.find(s => s.path === p)?.sourceHash
            ?? within.snapshots.find(s => s.path === p)?.sourceHash;
        parent.append(noteControls(note, async request => {
            const stale = () => disposed || result !== shown || scope !== within || element.hidden;
            if (busy || pending || automaticRunning || stale()) throw new Error('Reopen the current review.');
            if (target) {
                const edits = shown.edits.includes(target) ? shown.edits : [...shown.edits, target];
                const jumped = await hooks.jumpToEdit?.({repositoryId:within.repositoryId, projectKey:shown.projectKey ?? null,
                    edits, baselineHash}, target);
                if (!jumped || stale()) throw new Error('This passage no longer matches. Open the saved source and refresh the review.');
            }
            closeSuggestion();
            await respond(request, path, within.repositoryId, target?.original, baselineHash(path));
        }, Boolean(target)));
    }
    function readingFeedback() {
        const section = el('section', '', 'review-reading-feedback');
        section.setAttribute('aria-label', 'Reading feedback');
        const entries = result?.readingFeedback ?? [];
        if (!entries.length) {
            section.append(el('h3', 'Reading overview'), el('p', 'Reading feedback is unavailable for this saved review. Start a new review to get an overview, strengths and any warranted improvements.', 'review-guidance'));
            return section;
        }
        const content = el('div');
        const render = (index: number) => {
            const entry = entries[index];
            content.replaceChildren(el('h3', entry.coverageId === 'consolidation' ? 'Consolidated review' : 'Reading overview'), el('p', entry.feedback.overview));
            if (entry.coverageId === 'consolidation') content.append(el('p', 'Combined assessment of all completed reviewer passes. Individual assessments remain available in Review assessment.', 'review-guidance'));
            else if (entries.length > 1) content.append(el('p', `${entry.path} · ${entry.reviewer}. This assessment covers this reviewer’s selected source or chunk.`, 'review-guidance'));
            for (const [title, marker, points, assessment] of [
                ['Strengths', '✅', entry.feedback.strengths, entry.feedback.assessment?.strengths],
                ['Points for improvement', '❌', entry.feedback.improvements, entry.feedback.assessment?.improvements],
            ] as const) {
                const list = el('ul', '', 'review-feedback-list');
                for (const point of points) {
                    const item = el('li'), emoji = el('span', marker, 'review-feedback-marker');
                    emoji.setAttribute('aria-hidden', 'true');
                    const content = el('div');
                    content.append(el('span', typeof point === 'string' ? point : point.text));
                    if (typeof point !== 'string' && point.evidence) content.append(el('p', `Evidence: ${point.evidence}`, 'review-guidance'));
                    if (typeof point !== 'string' && point.editIds.length) {
                        const links = el('div', '', 'review-improvement-diffs');
                        for (const id of point.editIds) {
                            const index = result!.edits.findIndex(edit => edit.id === id), edit = result!.edits[index];
                            if (!edit) continue;
                            if (!waiting(edit)) links.append(el('p', `Diff ${index + 1} · ${decisionLabel(edit.status)}`, 'review-guidance'));
                            else {
                                const link = button(`Jump to diff ${index + 1}: ${clip(edit.original, 45) || '(insertion)'} → ${clip(edit.replacement, 45) || '(removal)'}`, () => { void jumpToEdit(edit); }, 'review-improvement-jump');
                                link.disabled = Boolean(edit.sourceStale) || !hooks.jumpToEdit;
                                links.append(link);
                                addNoteActions(links, point.text, edit.path, edit);
                            }
                        }
                        content.append(links);
                    } else if (marker === '❌') content.append(el('p', 'Advice only · no text change proposed.', 'review-guidance'));
                    if (marker === '❌' && (typeof point === 'string' || !point.editIds.length)) {
                        const text = typeof point === 'string' ? point : point.text;
                        const proof = typeof point === 'string' ? '' : point.evidence ?? '';
                        const target = evidenceTarget(scope?.snapshots ?? [], entry.path, proof, text);
                        const source = target?.path ?? (scope?.snapshots.length === 1 ? scope.snapshots[0].path : entry.path);
                        addNoteActions(content, text, source, target);
                    }
                    item.append(emoji, content); list.append(item);
                }
                content.append(el('h3', title));
                if (assessment) content.append(el('p', assessment));
                if (points.length) content.append(list);
                else if (!assessment) content.append(el('p', marker === '❌' ? 'No improvements suggested.' : 'No strengths listed.', 'review-guidance'));
            }
        };
        const consolidated = entries.findIndex(entry => entry.coverageId === 'consolidation');
        const workflow = result?.workflow;
        const contextual = entries.findIndex(entry => entry.coverageId && workflow?.coverage.some(call => call.id === entry.coverageId && workflow.definitions[call.reviewer]?.definition.id === 'contextual'));
        const initial = consolidated >= 0 ? consolidated : contextual >= 0 ? contextual : Math.max(0, entries.findIndex(entry => entry.feedback.assessment || entry.feedback.strengths.length || entry.feedback.improvements.length));
        if (entries.length > 1) {
            const label = el('label', 'Review assessment', 'review-feedback-picker'), select = el('select');
            entries.forEach((entry, index) => { const option = el('option', entry.coverageId === 'consolidation' ? 'Consolidated review · all reviewers' : `${entry.path} · ${entry.reviewer} · individual assessment ${index + 1}`); option.value = String(index); select.append(option); });
            select.value = String(initial);
            select.onchange = () => render(Number(select.value));
            label.append(select); section.append(label);
        }
        render(initial); section.append(content); return section;
    }
    async function jumpToEdit(edit: ReviewEdit) {
        if (!result || !scope || !hooks.jumpToEdit) return;
        const shown = result;
        try {
            const jumped = await hooks.jumpToEdit({repositoryId: scope.repositoryId, projectKey: shown.projectKey ?? null,
                edits: shown.edits, baselineHash: path => shown.workflow?.sources.find(s => s.path === path)?.sourceHash ?? scope?.snapshots.find(s => s.path === path)?.sourceHash}, edit);
            if (result !== shown || disposed) return;
            if (jumped) { tuck(); hooks.closePane?.(); hooks.focusEditor(); hooks.announce?.(`Jumped to suggestion in ${edit.path}.`); }
            else say('This suggestion could not be located in the current text. Open the matching saved source or refresh the review.', 'warning');
        } catch { if (result === shown) say('This suggestion could not be located in the current text. Refresh the review and try again.', 'warning'); }
    }
    function diffList() {
        const section = el('section', '', 'review-diff-list');
        section.setAttribute('aria-label', 'Diffs');
        section.append(el('h3', 'Diffs'));
        const pending = result!.edits.filter(waiting);
        if (!pending.length) section.append(el('p', result!.workflow?.coverage.some(call => call.status !== 'completed') ? 'No diffs retained yet.' : result!.edits.length ? 'No diffs awaiting your decision.' : 'No targeted edits suggested.', 'review-guidance'));
        else {
            section.append(el('p', 'Choose a diff to jump to that spot in your text.', 'review-guidance'));
            const list = el('ol');
            pending.forEach((edit, index) => {
                const item = el('li'), jump = button('', () => { void jumpToEdit(edit); }, 'review-diff-jump');
                jump.setAttribute('aria-description', clip(edit.reason, 160));
                jump.disabled = Boolean(edit.sourceStale) || !hooks.jumpToEdit;
                const preview = el('span', '', 'review-inline-diff'); preview.append(...inlineDiff(edit, contextFor(edit, hooks.capture()), 24).childNodes);
                jump.append(el('span', `Jump to diff ${index + 1}: ${meta(edit)}`, 'review-diff-location'), preview);
                item.append(jump); list.append(item);
            });
            section.append(list);
        }
        return section;
    }
    function renderSaved() {
        saved.replaceChildren();
        savedRecords = savedRecords.map(record => record.reviewId === result?.reviewId ? result : record);
        savedSection.hidden = !savedRecords.length;
        for (const record of savedRecords) {
            const list = Array.isArray(record.edits) ? record.edits : [];
            const names = [...new Set((record.workflow?.definitions ?? []).map(d => d.definition?.displayName).filter(Boolean))].join(', ');
            const paths = (record.workflow?.sources ?? []).filter(s => !s.readOnly).map(s => s.path).join(', ');
            // The accessible name stays the stable record name; the row shows what the author recognises.
            const reopen = button('', () => { void reopenSaved(record.reviewId); }, 'review-saved-item');
            reopen.disabled = Boolean(automaticRunning || pending || busy);
            reopen.setAttribute('aria-label', `Reopen saved review ${record.reviewId}`);
            const {decided, total} = countDecisions(list, waiting);
            reopen.append(el('span', [paths, names].filter(Boolean).join(' · ') || 'Saved review', 'review-saved-what'), el('span', `${decided} of ${total} decided`, 'review-saved-count'));
            if (record.reviewId === result?.reviewId) {
                reopen.setAttribute('aria-current', 'true');
                reopen.append(el('span', 'Open', 'review-chip'));
            }
            saved.append(reopen);
        }
    }
    // Context is display evidence, read from what is open now and shown only if the bytes still match.
    function contextFor(edit: ReviewEdit, current: ReviewScope | null): PatchContext | null {
        const snapshot = current?.snapshots.find(s => s.path === edit.path) ?? scope?.snapshots.find(s => s.path === edit.path);
        if (!snapshot)
            return null;
        const shift = lineageDelta(result?.edits ?? [], edit);
        return patchContext(snapshot.source, edit.fromUtf8 + shift, edit.toUtf8 + shift, edit.original);
    }
    /** One line of manuscript text: the removed words struck through, the added words highlighted. */
    function inlineDiff(edit: ReviewEdit, context: PatchContext | null, around: number) {
        const part = changedSpan(edit.original, edit.replacement);
        const near = trimmed((context?.before ?? '') + part.prefix, part.suffix + (context?.after ?? ''), around);
        const line = el('p', '', 'review-inline-diff');
        if (context?.cutBefore || near.cutBefore)
            line.append(el('span', '', 'review-cut'));
        line.append(near.before);
        if (part.removed)
            line.append(el('del', part.removed));
        if (part.added)
            line.append(el('ins', part.added));
        if (!part.removed && !part.added)
            line.append(el('span', '', 'review-point'));
        line.append(near.after);
        if (context?.cutAfter || near.cutAfter)
            line.append(el('span', '', 'review-cut'));
        return line;
    }
    function diffNotes(edit: ReviewEdit, context: PatchContext | null) {
        const nodes: HTMLElement[] = [];
        const note = invisibleChangeNote(edit.original, edit.replacement);
        if (note)
            nodes.push(el('p', note, 'review-guidance'));
        else if (!edit.original || !edit.replacement)
            nodes.push(el('p', edit.original ? 'Removal: this deletes the struck text and adds nothing.' : 'Insertion: this adds the highlighted text and removes nothing.', 'review-guidance'));
        if (!context)
            nodes.push(el('p', 'Surrounding text is not shown because the open source no longer matches this position. The exact patch is unchanged.', 'review-guidance'));
        return nodes;
    }
    const reviewers = (edit: ReviewEdit) => [...new Set((edit.provenance ?? []).map(p => p.displayName))].join(', ');
    function meta(edit: ReviewEdit) {
        if (result!.schemaVersion !== 2)
            return `${edit.role === 'proofreader' ? 'Proofreader' : 'Editor'} · ${edit.path}`;
        const many = (result!.workflow?.sources.filter(s => !s.readOnly).length ?? 1) > 1;
        return [many || !edit.location ? edit.path : '', edit.location ? `Line ${edit.location.line}` : '', reviewers(edit) || 'Reviewer'].filter(Boolean).join(' · ');
    }
    function technical(edit: ReviewEdit) {
        const details = el('details', '', 'review-technical');
        details.append(el('summary', 'Exact patch details'), el('p', `${edit.path}${edit.location ? ` · Captured line ${edit.location.line}, column ${edit.location.column}` : ''} · UTF-8 bytes ${edit.fromUtf8}–${edit.toUtf8}. Byte ranges remain authority.`));
        for (const p of edit.provenance ?? [])
            details.append(el('p', `${p.displayName} · ${p.instanceId} · definition v${p.definitionVersion} · ${p.model}`));
        if (edit.patchHash)
            details.append(el('p', `Patch SHA-256: ${edit.patchHash}`));
        if (edit.patch)
            details.append(el('code', edit.patch));
        return details;
    }
    function cardHead(item: HTMLElement, text: string, chip: string, warn = false) {
        const heading = el('h4', text);
        heading.tabIndex = -1;
        heading.id = `review-card-${uid}-${generation}-${edits.querySelectorAll('.review-card').length + 1}`;
        item.setAttribute('aria-labelledby', heading.id);
        const top = el('div', '', 'review-card-meta');
        top.append(heading, el('span', chip, `review-chip${warn ? ' review-chip-warning' : ''}`));
        item.append(top);
        return heading;
    }
    function decision(accept: HTMLButtonElement, reject: HTMLButtonElement, heading: HTMLElement, reason: string) {
        accept.className = 'review-approve';
        accept.dataset.editAction = 'accept';
        reject.dataset.editAction = 'reject';
        reject.className = 'review-keep';
        accept.setAttribute('aria-describedby', heading.id);
        reject.setAttribute('aria-describedby', heading.id);
        const controls = el('div', '', 'review-decision');
        controls.append(accept, reject);
        const why = el('p', '', 'review-why');
        why.dataset.approveReason = reason;
        why.hidden = true;
        return [controls, why];
    }
    function card(edit: ReviewEdit, current: ReviewScope | null) {
        const item = el('article', '', 'review-card review-edit');
        item.dataset.findingId = edit.id;
        const heading = cardHead(item, meta(edit), edit.sourceStale ? 'Source changed' : 'Waiting', Boolean(edit.sourceStale));
        const context = contextFor(edit, current);
        item.append(inlineDiff(edit, context, 60), ...diffNotes(edit, context));
        if (result!.schemaVersion === 2 && agreementLabel(edit)) {
            item.append(el('p', agreementLabel(edit), 'review-agreement'));
            if (reviewersOf(edit).length > 1)
                item.dataset.agreed = 'true';
        }
        for (const comment of edit.comments ?? [edit.reason])
            item.append(renderMarkdown(comment));
        if (edit.sourceStale)
            item.append(el('p', 'This source changed outside the accepted review lineage. Request a fresh review for this source; other files remain available.', 'drafting-warning'));
        addNoteActions(item, edit.comments?.join('\n') || edit.reason, edit.path, edit);
        const accept = button('Accept…', () => { void act([edit.id], true); });
        accept.dataset.unavailable = String(Boolean(edit.sourceStale));
        item.append(...decision(accept, button('Keep mine', () => { void act([edit.id], false); }), heading, edit.sourceStale ? 'Accept is off because this source changed. You can still keep your text.' : ''));
        if (result!.schemaVersion === 2)
            item.append(technical(edit));
        return item;
    }
    /** Competing alternatives for one span: one card, one choice, one decision. Nothing is chosen for the author. */
    function groupCard(members: ReviewEdit[], current: ReviewScope | null) {
        const item = el('article', '', 'review-card review-conflict');
        item.tabIndex = -1;
        item.dataset.conflictGroup = members[0].conflictGroup ?? '';
        const names = [...new Set(members.map(reviewers).filter(Boolean))].join(', ');
        const heading = cardHead(item, meta({...members[0], provenance: members.flatMap(m => m.provenance ?? [])}).replace(/[^·]*$/, ` ${names || 'Reviewer'}`).trim(), `${members.length} alternatives`);
        const comments = members.map(m => (m.comments ?? [m.reason]).join('\n\n'));
        const shared = comments.every(c => c === comments[0]);
        if (shared)
            for (const comment of members[0].comments ?? [members[0].reason])
                item.append(renderMarkdown(comment));
        const choices = el('fieldset', '', 'review-alternatives');
        choices.append(el('legend', 'Choose a replacement', 'review-label'));
        for (const [index, edit] of members.entries()) {
            const row = el('div', '', 'review-edit review-alt');
            row.dataset.findingId = edit.id;
            const label = el('label', '', 'review-choice');
            const choose = el('input');
            choose.type = 'radio';
            choose.name = `review-conflict-${uid}-${edit.conflictGroup}`;
            choose.checked = Boolean(edit.selected);
            choose.addEventListener('change', () => { void chooseAlternative(edit.id); });
            const context = contextFor(edit, current);
            label.append(choose, inlineDiff(edit, context, 32));
            row.append(label, ...diffNotes(edit, context));
            if (!shared)
                for (const comment of edit.comments ?? [edit.reason])
                    row.append(renderMarkdown(comment));
            if (edit.sourceStale)
                row.append(el('p', 'This source changed. This alternative cannot be accepted.', 'drafting-warning'));
            if (result!.schemaVersion === 2)
                row.append(technical(edit));
            addNoteActions(row, comments[index], edit.path, edit);
            row.dataset.index = String(index);
            choices.append(row);
        }
        item.append(choices);
        const chosen = members.find(m => m.selected);
        const accept = button(chosen ? (chosen.replacement ? `Accept “${clip(chosen.replacement.trim() || chosen.replacement, 28)}”…` : 'Accept removal…') : 'Choose an alternative first', () => { if (chosen) void act([chosen.id], true); });
        accept.dataset.unavailable = String(!chosen || Boolean(chosen.sourceStale));
        item.append(...decision(accept, button('Keep mine', () => { void act(members.map(m => m.id), false); }), heading, chosen?.sourceStale ? 'Accept is off because this source changed. You can still keep your text.' : ''));
        return item;
    }
    function publishMarks() {
        const shown = result, within = scope;
        delete markStatus.dataset.marked;
        markNote.hidden = true;
        if (!shown || !within) {
            hooks.marksChanged?.(null, () => { });
            update();
            return;
        }
        if (marksInvalidatedByTyping) {
            hooks.marksChanged?.(null, () => {});
            showInvalidatedMarks();
            return;
        }
        const open = countDecisions(shown.edits, waiting).open;
        hooks.marksChanged?.({ repositoryId: within.repositoryId, projectKey: shown.projectKey ?? null, edits: shown.edits, baselineHash: path => shown.workflow?.sources.find(s => s.path === path)?.sourceHash ?? within.snapshots.find(s => s.path === path)?.sourceHash }, marked => {
            if (result !== shown)
                return;
            if (marked === null) delete markStatus.dataset.marked; else markStatus.dataset.marked = String(marked);
            legend.hidden = !marked;
            markNote.hidden = marked === null || marked >= open;
            markNote.textContent = marked ? `${marked} of ${open} waiting ${open === 1 ? 'suggestion is' : 'suggestions are'} marked in the open text. The others belong to another file or no longer match.` : 'None of these suggestions is marked in the open text. They belong to another file, or the open text no longer matches this review.';
            update();
            // Fresh highlights after a decision: re-attach the open card to its new mark.
            if (suggestionDialog.open) anchorDialog(true);
        });
    }
    /** Where the reviewers landed, shown first so the decision context is above the reading overview and diff list. */
    function consensusCard() {
        const open = result!.edits.filter(edit => result!.schemaVersion === 2 ? waiting(edit) : false);
        const holder = el('div');
        holder.hidden = true;
        if (result!.schemaVersion !== 2 || !open.length)
            return holder;
        const consensus = summarizeConsensus(open);
        const summary = el('section', '', 'review-consensus');
        summary.setAttribute('aria-label', 'Review consensus');
        summary.append(el('h3', 'Where the reviewers landed', 'review-label'), el('p', consensusSentence(consensus)));
        summary.append(el('p', 'Agreement is a signal, not a decision. Nothing changes until you choose Accept.', 'review-guidance'));
        if (consensus.agreed.length) {
            summary.append(button('Go to first agreed suggestion', () => {
                const heading = edits.querySelector<HTMLElement>('[data-agreed="true"] h4');
                heading?.scrollIntoView({block: 'nearest'});
                heading?.focus();
            }));
        }
        return summary;
    }
    function render(preserveSuggestion = false) {
        if (preserveSuggestion) restoreSuggestionCard(); else closeSuggestion();
        edits.replaceChildren();
        historyHost.replaceChildren();
        aboutHost.replaceChildren();
        blob.textContent = result ? JSON.stringify(result, null, 2) : '';
        if ((result?.reviewId ?? null) !== shownReview) {
            shownReview = result?.reviewId ?? null;
            historyOpen = null;
        }
        view = result ? 'results' : 'setup';
        if(result&&scope)hooks.reviewChanged?.(result,scope);
        renderSaved();
        publishMarks();
        if (!result)
            return;
        const heading = el('h3', result.edits.length ? 'Suggestions for your decision' : 'Review result', 'sr-only');
        heading.tabIndex = -1;
        heading.dataset.resultsHeading = 'true';
        const blocked = el('p', '', 'drafting-warning review-blocked');
        blocked.dataset.blocked = 'true';
        blocked.hidden = true;
        edits.append(heading, blocked, consensusCard(), readingFeedback(), diffList());
        const incomplete = result.workflow && !result.workflow.coverage.every(c => c.status === 'completed');
        if (!result.edits.length && incomplete)
            edits.append(el('p', 'No suggestions have been retained from this incomplete review.', 'review-guidance'));
        const rejected = result.edits.filter(edit => edit.status === 'rejected').length;
        if (rejected && result.schemaVersion !== 2)
            edits.append(el('p', `${rejected} suggestion(s) dismissed. Rejected · local receipt retained.`, 'review-guidance'));
        const w = result.workflow;
        if (w && incomplete) {
            edits.append(el('p', authenticationFailed() ? 'This review is paused after an authorization failure. Completed results are kept. Reconnect the same account, then explicitly retry the unfinished calls.' : 'This review is incomplete. When the project reopens, interrupted calls and temporary failures are retried once, keeping completed results. Cancelled calls require explicit continuation.', 'drafting-warning'));
            w.coverage.forEach((call, index) => {
                if (['failed', 'cancelled', 'running', 'interrupted'].includes(call.status)) {
                    const reviewer = w.definitions[call.reviewer]?.definition.displayName ?? 'Consolidation';
                    edits.append(el('p', `${reviewer} · chunk ${index + 1} of ${w.coverage.length}: ${call.status === 'running' || call.status === 'interrupted' ? 'This call was interrupted.' : callFailure(call.error)}`, 'drafting-warning'));
                    const diagnostic = callDiagnostic(call);
                    if (diagnostic) edits.append(el('p', diagnostic, 'review-guidance'));
                }
            });
        }
        const listed = result.edits.filter(edit => result!.schemaVersion === 2 ? waiting(edit) : edit.status !== 'rejected');
        if (result.edits.length && !listed.length)
            edits.append(el('p', 'Every suggestion is decided. Your choices are recorded under More review actions.', 'review-guidance'));
        const current = hooks.capture();
        if (result.schemaVersion === 2 && listed.length) {
            const rank = (edit: ReviewEdit) => edit.conflictGroup ? 1 : reviewersOf(edit).length > 1 ? 0 : 2;
            listed.sort((a, b) => rank(a) - rank(b));
        }
        for (const members of groupDecisions(listed, decisionKey).values()) {
            const edit = members[0];
            if (edit.conflictGroup) edits.append(groupCard(members, current));
            else edits.append(edit.status === 'accepted' ? decidedCard(edit) : card(edit, current));
        }
        if (w) {
            const decided = result.edits.filter(e => !waiting(e));
            const history = el('details', '', 'review-history');
            history.append(el('summary', `Review decisions and history (${decided.length})`));
            history.open = historyOpen ?? false;
            history.addEventListener('toggle', () => { if (history.isConnected)
                historyOpen = history.open; });
            if (!decided.length)
                history.append(el('p', 'No decisions recorded yet.'));
            for (const item of decided) {
                const entry = el('article', '', 'review-history-item');
                entry.append(el('h4', decisionLabel(item.status)), el('p', `${item.path}${item.location ? ` · Captured line ${item.location.line}, column ${item.location.column}` : ''}`, 'review-where'));
                for (const comment of item.comments ?? [item.reason])
                    entry.append(renderMarkdown(comment));
                entry.append(el('h5', 'Text before this suggestion'), el('pre', item.original, 'question-text'), el('h5', 'Suggested text'), el('pre', item.replacement, 'question-text'));
                if (item.status === 'accepted')
                    entry.append(el('p', `${receipts.has(item.id) ? `Local receipt ${receipts.get(item.id)}. ` : ''}Open Changes to decide to see receipts and any available guarded revert.`, 'review-guidance'));
                if (item.status === 'rejected')
                    entry.append(el('p', 'Your source was not changed by this suggestion.', 'review-guidance'));
                if (item.status === 'supersededByAuthorChoice') {
                    const winner = result.edits.find(e => e.status === 'accepted' && e.conflictGroup && e.conflictGroup === item.conflictGroup);
                    if (winner)
                        entry.append(el('p', `Your approved alternative: ${winner.replacement}`, 'review-guidance'));
                }
                if (item.status === 'blockedByAppliedDecision')
                    entry.append(el('p', 'Request a fresh review if you still want this suggestion considered.', 'review-guidance'));
                history.append(entry);
            }
            historyHost.append(history);
        }
        const about = el('details', '', 'review-about');
        about.append(el('summary', 'About this review'), el('p', `${companyFor(result.model)} · ${result.model} · Request ${result.requestId}. Recorded provider metadata is not authenticated authorship.`));
        if (w) {
            const counts = new Map<string, number>();
            for (const c of w.coverage)
                counts.set(c.status, (counts.get(c.status) ?? 0) + 1);
            about.append(el('p', w.contextNotice), el('p', `Coverage: ${[...counts].map(([s, n]) => `${n} ${s}`).join(', ')}. ${w.coverage.every(c => c.status === 'completed') ? 'All selected calls completed.' : 'This review is incomplete.'}`));
        }
        aboutHost.append(about);
        update();
    }
    // Schema 1 keeps accepted edits listed (they are not dismissed), shown as decided rather than actionable.
    function decidedCard(edit: ReviewEdit) {
        const item = el('article', '', 'review-card review-edit review-decided');
        item.dataset.findingId = edit.id;
        cardHead(item, meta(edit), decisionLabel(edit.status));
        item.append(inlineDiff(edit, null, 60));
        for (const comment of edit.comments ?? [edit.reason])
            item.append(renderMarkdown(comment));
        item.append(el('p', 'Accepted · local receipt retained. Guarded undo is available in Changes to decide.', 'review-guidance'));
        return item;
    }
    /** Opens the next waiting suggestion's accept flow (its comparison dialog). Stops at a group that still needs a choice. */
    function openNextAccept(token: number) {
        if (!live(token) || busy || pending || element.hidden)
            return;
        for (const card of edits.querySelectorAll<HTMLElement>('.review-card')) {
            const accept = card.querySelector<HTMLButtonElement>('button[data-edit-action="accept"]');
            if (!accept || accept.disabled)
                continue;
            if (accept.dataset.unavailable === 'true') {
                if (card.classList.contains('review-conflict'))
                    return;
                continue;
            }
            accept.click();
            return;
        }
    }
    function focusCard(index: number, note?: string, warning = false) {
        const rows = [...edits.querySelectorAll<HTMLElement>('.review-edit')];
        const item = rows[Math.min(index, rows.length - 1)];
        const box = item?.closest<HTMLElement>('.review-card');
        const heading = edits.querySelector<HTMLElement>('[data-results-heading]');
        const target = box?.querySelector<HTMLElement>('button[data-edit-action="accept"]:not(:disabled)') ?? item?.querySelector<HTMLElement>('input[type=radio]:not(:disabled)') ?? box?.querySelector<HTMLElement>('input[type=radio]:not(:disabled)') ?? box?.querySelector<HTMLElement>('h4') ?? heading ?? title;
        if (note)
            say(note, warning ? 'warning' : 'note');
        if (element.hidden) { hooks.focusEditor(); return; }
        target.focus({ preventScroll: true });
        target.scrollIntoView?.({ block: 'nearest' });
    }
    function openCard(box: HTMLElement) {
        edits.querySelectorAll('.review-opened').forEach(n => n.classList.remove('review-opened'));
        box.classList.add('review-opened');
        const group = box.classList.contains('review-conflict');
        const target = group ? box : box.querySelector<HTMLElement>('h4') ?? box;
        target.tabIndex = -1;
        say(group ? 'Opened the competing suggestions for this text. Nothing is chosen.' : `Opened ${box.querySelector('h4')?.textContent ?? 'this suggestion'}.`);
        updateStrip();
        target.focus({ preventScroll: true });
        box.scrollIntoView?.({ block: 'start' });
    }
    // The same opening the in-text marks use: it shows a card and never applies, rejects or chooses.
    function step(direction: 1 | -1) {
        const cards = [...edits.querySelectorAll<HTMLElement>('.review-card')];
        if (!cards.length) return;
        const at = cards.findIndex(c => c.classList.contains('review-opened'));
        openCard(cards[at < 0 ? (direction > 0 ? 0 : cards.length - 1) : (at + direction + cards.length) % cards.length]);
    }
    function returnToInlineSuggestions() {
        if (!hooks.rail || !hooks.closePane || element.hidden) return;
        hide();
        hooks.closePane();
        hooks.announce?.(`Review complete. Editors closed. ${plural(countDecisions(result?.edits ?? [], waiting).open, 'suggestion')} ready in the manuscript. Reopen Editors for the review assessment.`);
    }
    async function submit(continuing = false) {
        if (pending || busy || (!continuing && scopeProblem()) || !ready() || !scope || !core.requestReview)
            return;
        if (continuing && authenticationFailed() && !authenticationRecovered()) { say('Reconnect the same ChatGPT account before retrying this review. Completed results are kept.', 'warning'); return; }
        const continuationProblem = continuing ? hooks.recoveryUnavailable?.() : null;
        if (continuationProblem) { say(continuationProblem, 'warning'); return; }
        if (!globalThis.crypto?.randomUUID) {
            say('A secure request identifier is unavailable. Reopen Studio.');
            return;
        }
        const token = generation;
        if (!continuing && recaptureLibrary) {
            busy = true; update();
            try {
                const current = await recaptureLibrary();
                if (!live(token)) return;
                const paths = new Set(scope.snapshots.map(snapshot => snapshot.path));
                const retained = current.ordered.filter(snapshot => paths.has(snapshot.path));
                if (retained.length !== paths.size || JSON.stringify(retained) !== JSON.stringify(scope.snapshots)) {
                    say('A selected source changed. Close this review and prepare it again before sending.');
                    preparedRequest = null; return;
                }
            } catch (error) { if (live(token)) say(message(error), 'warning'); return; }
            finally { if (live(token)) { busy = false; update(); } }
        }
        const requestId = crypto.randomUUID();
        const oldResult = result;
        const request: ReviewRequest = workflowMode ? { ...preparedRequest!, requestId } : { requestId, repositoryId: scope.repositoryId, scope: scope.scope, snapshots: scope.snapshots.map(s => ({ ...s })) };
        if (workflowMode && !continuing && !preparedRequest)
            return;
        let completedSuccessfully = false;
        pending = requestId;
        background.start(requestId, scope.label, workflowMode ? coverage.length || null : 1);
        if (continuing && oldResult?.workflow) background.progress(requestId, oldResult.workflow.coverage.filter(c => c.status === 'completed').length, oldResult.workflow.coverage.length);
        activityPhase = '';
        activityDetail.textContent = continuing ? 'Resuming unfinished calls; completed results are kept…' : 'Preparing the selected review calls…';
        callProgress.removeAttribute('value');
        if (!continuing)
            result = null;
        render();
        retry.hidden = true;
        say(workflowMode ? 'Your selected reviewers are reviewing this captured scope. You can keep writing.' : 'Proofreader and editor are reviewing this snapshot. You can keep writing.');
        update();
        if (workflowMode && !element.hidden) {
            activity.focus({preventScroll: true});
            activity.scrollIntoView?.({block: 'nearest'});
        }
        timer = setTimeout(() => { if (!live(token) || pending !== requestId)
            return; background.finish(requestId, 'attention', 'Review timed out. Open the review to retry; your text was not changed.'); cancelRequest(); say('Review timed out locally. Usage may count. Retry when ready; your manuscript was not changed.'); update(); }, workflowMode ? 8 * (3 * 185000 + 1000) + 5000 : 185000);
        try {
            const connection = { generation: config!.generation, accountId: config!.activeAccountId!, model: config!.model! };
            const onProgress = (event: ReviewProgress) => {
                if (!live(token) || pending !== requestId || event.requestId !== requestId || !scope || !event.totalCalls ||
                    ![event.completedCalls, event.totalCalls, event.reviewer, event.sourceIndex, event.chunkIndex, event.receivedBytes, event.suggestions].every(n => Number.isSafeInteger(n) && n >= 0) ||
                    event.completedCalls > event.totalCalls || event.chunkIndex < 1 || event.chunkIndex > event.totalCalls ||
                    !['running', 'receiving', 'completed', 'failed', 'cancelled'].includes(event.status)) return;
                const reviewerId = (continuing ? oldResult?.workflow?.definitions.map(d => d.definition.id) : preparedRequest?.workflow?.reviewers)?.[event.reviewer];
                const reviewer = definitions.find(d => d.id === reviewerId)?.displayName ?? 'Consolidation';
                const phase = event.status === 'running' ? 'waiting for response' : event.status === 'receiving' ? 'receiving response' : event.status === 'completed' ? 'call completed' : event.status === 'cancelled' ? 'call cancelled' : 'call failed';
                const detail = `${reviewer} · chunk ${event.chunkIndex} of ${event.totalCalls} · ${phase}${event.status === 'receiving' ? ` · ${size(event.receivedBytes)} received` : ''}. ${event.completedCalls} of ${event.totalCalls} calls completed · ${plural(event.suggestions, 'suggestion')} retained.`;
                background.progress(requestId, event.completedCalls, event.totalCalls);
                callProgress.max = event.totalCalls;
                callProgress.value = event.completedCalls;
                activityDetail.textContent = detail;
                const key = `${event.chunkIndex}:${event.status}`;
                if (key !== activityPhase) {
                    activityPhase = key;
                    say(`${reviewer} · chunk ${event.chunkIndex} of ${event.totalCalls} · ${phase}. ${event.completedCalls} of ${event.totalCalls} calls completed.`);
                }
            };
            authenticationProof = null; // Each explicit retry consumes the native recovery proof.
            const answer = continuing && oldResult && core.continueReview ? await core.continueReview(scope.repositoryId, oldResult.reviewId, requestId, connection, onProgress) : await core.requestReview(request, connection, onProgress);
            if (!live(token) || pending !== requestId)
                return;
            if (continuing && answer.reviewId !== oldResult?.reviewId)
                throw new Error('The continued response belongs to another review. Saved results were preserved.');
            result = validate(answer, requestId);
            if (!continuing) marksInvalidatedByTyping = false;
            completedSuccessfully = !result.workflow || result.workflow.coverage.every(call => call.status === 'completed');
            const completed = result.workflow?.coverage.filter(c => c.status === 'completed').length;
            const total = result.workflow?.coverage.length;
            if (authenticationFailed())
                say(`Review paused: ChatGPT authorization failed. ${completed} of ${total} calls completed. Reconnect the same account to resume; completed results are saved.`, 'warning');
            else if (automaticRunning && continuesAutomatically(result)) {
                // Native dispatch sends at most eight calls per batch. Queued calls are not
                // failures; the automatic loop sends the next batch, so do not warn here.
                say(`Batch finished. ${completed} of ${total} calls completed. Sending the next batch…`);
                render();
                return result;
            }
            else if (completed !== undefined && completed !== total)
                say(`Review incomplete. ${completed} of ${total} calls completed. ${plural(countDecisions(result.edits, waiting).open, 'suggestion')} retained. Check the call details below.`, 'warning');
            else say(`Review ready. ${plural(countDecisions(result.edits, waiting).open, 'suggestion')} to decide, one at a time.`);
            background.finish(requestId, completed !== undefined && completed !== total ? 'attention' : 'complete',
                completed !== undefined && completed !== total ? `Review incomplete. ${completed} of ${total} calls completed.` : `Review complete. ${plural(countDecisions(result.edits, waiting).open, 'suggestion')} ready.`);
            render();
            // Earlier reviews comes from the host's saved records, so the new one appears there too.
            if (workflowMode)
                void savedReviews();
            return result;
        }
        catch (error) {
            if (live(token)) {
                background.finish(requestId, 'attention', 'Review could not be completed.');
                recoveryNeeded = continuing && /captured source or context changed|invalid|malformed/i.test(message(error));
                say(message(error), 'warning');
                // Continuation must never fall back to resubmitting an old full capture.
                retry.hidden = continuing && Boolean(oldResult?.workflow);
            }
        }
        finally {
            if (live(token)) {
                clearTimeout(timer);
                pending = null;
                update();
                if (completedSuccessfully && !automaticRunning) returnToInlineSuggestions();
            }
        }
    }
    async function refreshResult(quiet = false) {
        if (!result || !scope || busy || pending || automaticRunning || !core.getReview)
            return;
        const token = generation;
        const repositoryId = scope.repositoryId;
        const reviewId = result.reviewId;
        busy = true;
        update();
        try {
            const next = await core.getReview(repositoryId, reviewId);
            if (live(token) && result?.reviewId === reviewId && scope?.repositoryId === repositoryId) {
                checkReviewVersion(next, reviewId, result.revision);
                result = validate(next);
                if (!quiet) marksInvalidatedByTyping = false;
                render();
                if (!quiet) say('Review decisions refreshed from the native host.');
            }
        }
        catch (error) {
            if (live(token))
                say(message(error), 'warning');
        }
        finally {
            if (live(token)) {
                busy = false;
                update();
            }
        }
    }
    async function discardSavedReview() {
        if (!scope || !result || !core.discardReview || busy || pending || automaticRunning) return;
        const token = generation;
        busy = true; update();
        try {
            await core.discardReview(scope.repositoryId, result.reviewId, result.revision ?? 0);
            if (!live(token)) return;
            clear(); hooks.focusEditor(); hooks.announce?.('Saved review discarded. Manuscript preserved.');
        } catch (error) { if (live(token)) say(message(error), 'warning'); }
        finally { if (live(token)) { busy = false; update(); } }
    }
    async function startFreshReview() {
        if (!scope || busy || pending || automaticRunning) return;
        const token = generation;
        const prior = scope;
        const saved = result?.workflow;
        // A reopened review can belong to different sources from the open editor.
        // Retain those exact paths and target/context roles, never guess a new chapter.
        const previous: ReviewScope = saved ? {
            ...prior, scope: result!.scope,
            snapshots: [...saved.sources].sort((a, b) => a.order - b.order).map(source =>
                prior.snapshots.find(snapshot => snapshot.path === source.path) ?? {path: source.path, source: '', sourceHash: source.sourceHash}),
            targetPaths: saved.sources.filter(source => !source.readOnly).map(source => source.path),
            // Saved records do not carry the original library picker callback.
            // Without one, all non-target sources remain explicit read-only context.
            contextPaths: recaptureLibrary ? prior.contextPaths : undefined,
            selectedRange: undefined,
        } : prior;
        const selectedReviewers = saved?.definitions.map(item => item.definition.id) ?? reviewerIds;
        busy = true;
        invalidatePreview();
        toggleMenu(false);
        say('Capturing current source text for a new review…');
        try {
            let captured: ReviewScope | null;
            if (recaptureLibrary) {
                const current = await recaptureLibrary();
                const paths = new Set(previous.snapshots.map(s => s.path));
                const snapshots = current.ordered.filter(s => paths.has(s.path));
                if (snapshots.length !== paths.size) throw new Error('A saved review source is no longer in the selected library scope. Choose the scope again.');
                captured = {...previous, snapshots, targetPaths: previous.targetPaths ?? current.targets.map(s => s.path), contextPaths: current.context.filter(s => paths.has(s.path)).map(s => s.path), selectedRange: undefined};
            } else if (hooks.recapture) captured = await hooks.recapture(previous);
            else {
                captured = previous.scope === 'chapter' && hooks.captureChapter ? await hooks.captureChapter() : hooks.capture();
                if (!captured || captured.repositoryId !== previous.repositoryId || captured.scope !== previous.scope ||
                    JSON.stringify(captured.snapshots.map(s => s.path)) !== JSON.stringify(previous.snapshots.map(s => s.path)))
                    throw new Error('Open the original review scope before capturing a new review. The saved review is unchanged.');
                captured = {...previous, snapshots: captured.snapshots, selectedRange: undefined};
            }
            if (!live(token)) return;
            if (!captured || captured.repositoryId !== prior.repositoryId) throw new Error('The review project changed during capture. Nothing was sent.');
            scope = {...captured, snapshots: captured.snapshots.map(snapshot => ({...snapshot}))};
            selectedPaths = new Set(scope.targetPaths ?? scope.snapshots.map(snapshot => snapshot.path));
            useSelection = false;
            reviewerIds = selectedReviewers.filter(id => definitions.some(definition => definition.id === id));
            const missingReviewers = selectedReviewers.filter(id => !reviewerIds.includes(id));
            recoveryNeeded = false; discardConfirmation.hidden = true;
            view = 'setup';
            sourceSignature = '';
            sources.replaceChildren();
            if (!workflowMode) for (const snapshot of scope.snapshots) {
                const text = el('pre', snapshot.source, 'question-text'); text.tabIndex = 0;
                sources.append(el('h3', snapshot.path), text);
            }
            scopeCards_(); settings();
            retry.hidden = true;
            say(`Current text captured. Preview this new review before sending. The earlier review and its decisions are saved.${missingReviewers.length ? ` Unavailable saved reviewers: ${missingReviewers.join(', ')}. Choose available reviewers in setup; none were substituted.` : ''}`);
        } catch (error) {
            if (live(token)) say(message(error), 'warning');
        } finally {
            if (live(token)) {
                busy = false; update();
                if (!element.hidden && view === 'setup') (firstSetupControl() ?? run).focus();
            }
        }
    }
    async function act(editIds: string[], accept: boolean) {
        if (busy || pending || automaticRunning || !result || !scope || !editIds.length)
            return;
        const modalDecision = suggestionDialog.open;
        const preferredIds = modalDecision ? [...dialogCards.slice(dialogIndex), ...dialogCards.slice(0, dialogIndex)].flatMap(suggestionIds) : [];
        const token = generation;
        const repositoryId = scope.repositoryId;
        const editId = editIds[0];
        const guard = () => !live(token) ? 'Review scope changed. Start a new review.' : hooks.unavailable(true);
        const position = Math.max(0, [...edits.querySelectorAll<HTMLElement>('.review-edit')].findIndex(n => n.dataset.findingId === editId));
        let outcome: ProposalOutcome | null = null;
        let note: string | undefined;
        let failed = false;
        let advance = false;
        busy = true;
        update();
        try {
            const problem = accept && hooks.unavailable(false);
            if (problem) throw new Error(problem);
            outcome = await decideReview(core, {
                repositoryId, review: result, live: () => live(token), guard, validate,
                updated: record => { result = record; },
                approveReview: hooks.approveReview, reviewProposal: hooks.reviewProposal,
            }, editIds, accept);
            if (live(token)) {
                if (outcome?.receipt.status === 'completed') receipts.set(editId, outcome.receipt.id);
                render(modalDecision && suggestionDialog.open);
                const after = result.edits.find(e => e.id === editId);
                const replaced = result.edits.filter(e => e.status === 'supersededByAuthorChoice' && after?.conflictGroup && e.conflictGroup === after.conflictGroup).length;
                note = !accept ? `Kept your text. Your manuscript was not changed.${editIds.length > 1 ? ` ${editIds.length} alternatives were dismissed.` : ''} Other suggestions are unchanged.`
                    : after?.status === 'accepted' ? `Applied to ${after.path} after your confirmation.${receipts.has(editId) ? ` Local receipt ${receipts.get(editId)}.` : ''}${replaced ? ` ${replaced} competing ${replaced === 1 ? 'alternative was' : 'alternatives were'} dismissed.` : ''} Other suggestions are unchanged.`
                    : 'Not applied. This suggestion is still waiting for your decision, and your manuscript was not changed by it.';
                const unconfirmed = outcome && (outcome.receipt.status !== 'completed' || after?.status !== 'accepted');
                if (unconfirmed) note = 'The change could not be confirmed. Check the scene and History before trying again.';
                if (outcome?.warning) note += ` ${outcome.warning}`;
                failed = Boolean(unconfirmed || outcome?.warning);
                advance = accept && after?.status === 'accepted' && !failed;
            }
        }
        catch (error) {
            if (live(token)) {
                render(modalDecision && suggestionDialog.open);
                note = message(error);
                failed = true;
            }
        }
        finally {
            if (live(token)) {
                busy = false;
                update();
                if (!modalDecision || !resumeSuggestion(preferredIds, note, failed)) focusCard(position, note, failed);
                // After a confirmed Accept, load the next suggestion's comparison. Nothing is applied until its own Accept.
                if (advance && !modalDecision) queueMicrotask(() => openNextAccept(token));
            }
        }
    }
    function invalidatePreview() { editGeneration++; preparedRequest = null; coverage = []; batchPreview.replaceChildren(); update(); }
    function scopeCards_() {
        scopeCards.replaceChildren();
        targets.replaceChildren();
        if (!scope) return;
        const many = scope.snapshots.length > 1;
        const editable = scope.snapshots.filter(s => !workflowMode || selectedPaths.has(s.path));
        const words = plural(editable.reduce((n, s) => n + wordCount(s.source), 0), 'word');
        const name = scope.contextPaths ? 'Selected scenes' : scope.scope === 'chapter' ? 'This chapter' : 'This scene';
        const detail = scope.contextPaths ? `${plural(editable.length, 'sheet')} to edit · ${words}` : `${scope.scope === 'chapter' ? 'Mapped chapter' : 'Source file'} · ${scope.label} · ${words}`;
        const option = (heading: string, sub: string, checked: boolean, choose: (() => void) | null) => {
            const text = el('span', '', 'review-scope-text');
            text.append(el('span', heading, 'review-scope-name'), el('span', sub, 'review-scope-detail'));
            if (!choose) { const card = el('div', '', 'review-scope-card review-scope-only'); card.append(text); return card; }
            const label = el('label', '', 'review-scope-card');
            const radio = el('input');
            radio.type = 'radio';
            radio.name = `review-scope-${uid}`;
            radio.checked = checked;
            radio.onchange = () => { if (radio.checked) choose(); };
            label.append(radio, text);
            return label;
        };
        const range = workflowMode ? scope.selectedRange : undefined;
        if (range) {
            scopeCards.append(option(name, detail, !useSelection, () => { useSelection = false; invalidatePreview(); }));
            scopeCards.append(option('Selection only', `Rest of ${scope.contextPaths ? 'the scene' : 'the scene'} sent as read-only context`, useSelection, () => { useSelection = true; invalidatePreview(); }));
        }
        else
            scopeCards.append(option(name, detail, true, null));
        const chapterLabel = hooks.chapterLabel?.();
        if (scope.scope === 'scene' && chapterLabel && hooks.captureChapter) {
            const chapter = button('', () => { void captureChapter(); }, 'review-scope-card review-scope-more');
            const text = el('span', '', 'review-scope-text');
            text.append(el('span', 'This chapter…', 'review-scope-name'), el('span', `${chapterLabel} · every scene in the chapter, for targeted edits`, 'review-scope-detail'));
            chapter.append(text);
            chapter.disabled = busy || Boolean(pending);
            scopeCards.append(chapter);
        }
        if (workflowMode && (scope.scope === 'chapter' || (chapterLabel && hooks.captureChapter))) {
            const quick = button('Run all reviewers on this chapter', () => { void reviewChapter(); }, 'review-scope-card primary');
            quick.title = `Runs mechanical, story/clarity, and all saved custom agents, then consolidation. Sends this chapter to ${claudeActive() ? 'Claude with your selected model' : 'your selected ChatGPT account and model'}.`;
            quick.disabled = busy || Boolean(pending) || automaticRunning;
            scopeCards.append(quick);
        }
        if (libraryEntry)
            scopeCards.append(libraryEntry);
        if (!workflowMode || !many)
            return;
        targets.append(el('p', scope.contextPaths ? 'Unchecked scenes stay read-only context.' : 'Unchecked scenes are sent as read-only context.', 'review-scope-detail'));
        for (const snapshot of scope.snapshots) {
            const label = el('label', '', 'review-target');
            const check = el('input');
            check.type = 'checkbox';
            check.checked = selectedPaths.has(snapshot.path);
            check.onchange = () => { if (scope?.targetPaths) useSelection = false; if (check.checked)
                selectedPaths.add(snapshot.path);
            else
                selectedPaths.delete(snapshot.path); invalidatePreview(); scopeCards_(); [...targets.querySelectorAll<HTMLInputElement>('input[data-path]')].find(n => n.dataset.path === snapshot.path)?.focus(); };
            check.dataset.path = snapshot.path;
            const unchecked = scope.contextPaths && !scope.contextPaths.includes(snapshot.path) ? 'excluded if unchecked' : 'context if unchecked';
            label.append(check, el('span', `Revise in ${snapshot.path}`), el('span', ` · ${unchecked}`, 'review-scope-detail'));
            targets.append(label);
        }
    }
    async function captureChapter() {
        if (!hooks.captureChapter || busy || pending) return;
        const token = generation;
        busy = true;
        scopeCards_(); update(); say('Capturing chapter source scenes…');
        try {
            const captured = await hooks.captureChapter();
            if (!live(token)) return;
            scope = {...captured, snapshots: captured.snapshots.map(s => ({...s}))};
            selectedPaths = new Set(scope.snapshots.map(s => s.path));
            useSelection = false;
            recaptureLibrary = null;
            invalidatePreview();
            if (!workflowMode) {
                sources.replaceChildren();
                for (const snapshot of scope.snapshots) {
                    const text = el('pre', snapshot.source, 'question-text'); text.tabIndex = 0;
                    sources.append(el('h3', snapshot.path), text);
                }
            }
            say('Entire chapter captured. Review the source preview, then explicitly send for targeted edits.');
        } catch (error) {
            if (live(token)) say(message(error), 'warning');
        } finally {
            if (live(token)) {busy = false; scopeCards_(); update(); firstSetupControl()?.focus();}
        }
    }
    async function reloadReviewers(selectId?: string) {
        const token = generation;
        const custom = await core.listCustomReviewers?.() ?? [];
        const values = await core.reviewDefinitions!();
        if (!live(token))
            return;
        definitions = values;
        customReviewers = custom;
        reviewerIds = reviewerIds.filter(id => definitions.some(d => d.id === id));
        if (selectId && !reviewerIds.includes(selectId) && reviewerIds.length < MAX_REVIEWERS)
            reviewerIds = definitions.map(d => d.id).filter(id => id === selectId || reviewerIds.includes(id));
        if (!reviewerIds.length)
            reviewerIds = [definitions[0]?.id ?? ''];
        invalidatePreview();
    }
    function settings() {
        setup.replaceChildren();
        if (!workflowMode) return;
        const set = el('fieldset', '', 'review-reviewers');
        set.append(el('legend', 'Reviewers', 'review-label'));
        const chips = el('div', '', 'review-chips');
        for (const d of definitions) {
            const on = reviewerIds.includes(d.id);
            const chip = button('', () => {
                if (on && reviewerIds.length === 1) { say('Keep at least one reviewer.'); return; }
                reviewerIds = on ? reviewerIds.filter(id => id !== d.id) : definitions.map(x => x.id).filter(id => id === d.id || reviewerIds.includes(id));
                invalidatePreview(); settings(); update();
                [...setup.querySelectorAll<HTMLElement>('[data-reviewer]')].find(n => n.dataset.reviewer === d.id)?.focus();
            }, 'review-chip-toggle');
            chip.dataset.reviewer = d.id;
            chip.setAttribute('aria-pressed', String(on));
            chip.title = `${d.displayName} · version ${d.version}`;
            if (on) chip.append(icon('M3 7.5l2.5 2.5L11 4.5'));
            chip.append(document.createTextNode(d.displayName));
            if (!on && reviewerIds.length >= MAX_REVIEWERS) chip.dataset.full = 'true';
            chips.append(chip);
            const custom = customReviewers.find(c => c.id === d.id);
            if (custom && core.saveCustomReviewer) chips.append(iconButton(`Edit ${d.displayName}`, 'M2 12l1-3.5L9.5 2l2.5 2.5L5.5 11 2 12z', () => { editing = {...custom}; settings(); setup.querySelector<HTMLElement>('.review-agent-name')?.focus(); }, 'review-chip-edit'));
        }
        if (core.saveCustomReviewer && !editing) chips.append(button('+ New reviewer', () => { editing = blankReviewer(); settings(); setup.querySelector<HTMLElement>('.review-agent-name')?.focus(); }, 'review-chip-toggle review-chip-new'));
        set.append(chips);
        if (editing) set.append(reviewerEditorForm(core, editing, {
            saved: async saved => { await reloadReviewers(saved.id); editing = null; settings(); update(); },
            deleted: async () => { await reloadReviewers(); editing = null; settings(); update(); },
            cancel: () => { editing = null; settings(); update(); },
        }));
        if (definitions.length > 1) set.append(el('p', `Choose 1 to ${MAX_REVIEWERS}. Each reviewer is a separate advisory pass.`, 'review-scope-detail'));
        const noteToggle = button(noteOpen ? '− Note for reviewers' : '+ Note for reviewers', () => { noteOpen = !noteOpen; settings(); update(); (noteOpen ? setup.querySelector<HTMLElement>('textarea') : setup.querySelector<HTMLElement>('.review-note-toggle'))?.focus(); }, 'review-note-toggle');
        noteToggle.setAttribute('aria-expanded', String(noteOpen));
        set.append(noteToggle);
        if (noteOpen) {
            const label = el('label', 'Note for reviewers · read-only context, not edited', 'review-note');
            const area = el('textarea');
            area.value = contextNote;
            area.oninput = () => { contextNote = area.value; invalidatePreview(); };
            label.append(area);
            set.append(label);
        }
        setup.append(set);
    }
    async function configureWorkflow() { const token = generation; try {
        // Listing reloads saved custom definitions in the native host before reading its catalog.
        const custom = await core.listCustomReviewers?.() ?? [];
        const values = await core.reviewDefinitions!();
        if (!live(token))
            return false;
        definitions = values;
        customReviewers = custom;
        if (!definitions.some(d => d.id === reviewerIds[0]))
            reviewerIds = [definitions[0]?.id ?? ''];
        settings();
        await savedReviews();
        return true;
    }
    catch (error) {
        if (live(token))
            say('Reviewers could not be loaded. Close and reopen Whole scene to retry. If this continues, check for a Heinlein Studio update.', 'warning');
        return false;
    }
    finally {
        if (live(token))
            update();
    } }
    async function prepareBatch() {
        if (busy || pending || scopeProblem() || !scope || !core.previewReview)
            return;
        const token = generation, inputs = editGeneration;
        const ranges = useSelection && scope.selectedRange && selectedPaths.size === 1 && selectedPaths.has(scope.selectedRange.path) ? [scope.selectedRange] : [];
        const contextPaths = scope.contextPaths;
        const context = scope.snapshots.filter(s => !selectedPaths.has(s.path) && (!contextPaths || contextPaths.includes(s.path))).map(s => ({ ...s }));
        const includedPaths = new Set([...selectedPaths, ...context.map(s => s.path)]);
        const fullContextOrder = scope.contextPaths?.filter(path => includedPaths.has(path));
        const request: ReviewRequest = { requestId: crypto.randomUUID(), repositoryId: scope.repositoryId, scope: scope.scope, snapshots: scope.snapshots.filter(s => selectedPaths.has(s.path)).map(s => ({ ...s })), workflow: { consolidate: true, reviewers: [...reviewerIds], context, contextNote, ranges, ...(fullContextOrder ? {fullContextOrder} : {}) } };
        busy = true;
        update();
        try {
            const next = await core.previewReview(request);
            if (!live(token) || inputs !== editGeneration)
                return;
            preparedRequest = request;
            coverage = next;
            batchPreview.replaceChildren(el('h3', 'Exact batch preview'), el('p', `${reviewerIds.length} reviewer(s), ${new Set(next.filter(c => c.id !== 'consolidation').map(c => `${c.sourceIndex}:${c.fromUtf8}:${c.toUtf8}`)).size} editable chunks, ${next.length} selected calls including one final consolidation pass. Calls are sent in batches of up to 8, one batch after another, until all ${next.length} have run. Interrupted chunks retry up to two times; additional plan usage may count.`), el('p', fullContextOrder ? 'Each target call includes the complete selected context in library order.' : 'Each call has bounded neighboring context and the selected read-only context, not the whole work at once.'), el('p', 'Sent to OpenAI with your selected ChatGPT account and model. Plan usage may count.'));
            if (fullContextOrder) for (const path of fullContextOrder) { const snapshot = scope.snapshots.find(item => item.path === path)!; batchPreview.append(el('p', `Context: ${path} · ${bytes(snapshot.source).toLocaleString()} UTF-8 bytes`)); }
            const details = el('details');
            details.append(el('summary', 'Reviewer definitions and chunk coverage'));
            for (const id of reviewerIds) {
                const d = definitions.find(d => d.id === id)!;
                details.append(el('h4', `${d.displayName} · ${d.id} · v${d.version}`), el('p', d.instructions));
            }
            for (const c of next)
                details.append(el('p', `Reviewer ${c.reviewer + 1}: ${request.snapshots[c.sourceIndex]?.path}, editable UTF-8 bytes ${c.fromUtf8}–${c.toUtf8}; read-only neighbors ${c.windowFrom}–${c.windowTo}.`));
            for (const c of next)
                for (const range of c.contextRanges ?? [])
                    details.append(el('p', `Reviewer ${c.reviewer + 1}: read-only context ${request.workflow!.context[range.sourceIndex]?.path}, UTF-8 bytes ${range.fromUtf8}–${range.toUtf8}.`));
            batchPreview.append(details);
            preview.open = true;
            say(automaticRunning ? 'Running all chapter reviewers, including saved custom agents, then consolidation. Remaining batches continue automatically.' : `Ready to send ${plural(next.length, 'call')}. Check the batch and text below, then choose Run review.`);
        }
        catch (error) {
            if (live(token))
                say(message(error), 'warning');
        }
        finally {
            if (live(token)) {
                busy = false;
                update();
            }
        }
    }
    async function savedReviews() { if (!core.listReviews || !scope)
        return; const token = generation; try {
        const records = await core.listReviews(scope.repositoryId);
        if (!live(token))
            return;
        savedRecords = records;
        renderSaved();
        update();
    }
    catch (error) {
        if (live(token))
            say(message(error), 'warning');
    } }
    async function reopenSaved(id: string) { if (busy || pending || automaticRunning || !scope || !core.getReview)
        return false; const token = generation; busy = true; update(); try {
        const next = await core.getReview(scope.repositoryId, id);
        if (live(token)) {
            checkReviewVersion(next, id, result?.reviewId === id ? result.revision : undefined);
            result = validate(next);
            recoveryNeeded = false; discardConfirmation.hidden = true;
            recaptureLibrary = null;
            marksInvalidatedByTyping = false;
            render();
            say('Saved review reopened without running reviewers.');
            title.focus();
            return true;
        }
    }
    catch (error) {
        if (live(token))
            say(message(error), 'warning');
    }
    finally {
        if (live(token)) {
            busy = false;
            update();
        }
    }
    return false;
    }
    async function chooseAlternative(id: string) {
        if (busy || pending || automaticRunning || !scope || !result || !core.chooseReviewEdit) return;
        const modalChoice = suggestionDialog.open;
        const token = generation;
        const reviewId = result.reviewId;
        const position = Math.max(0, [...edits.querySelectorAll<HTMLElement>('.review-edit')].findIndex(n => n.dataset.findingId === id));
        let chosen: string | undefined;
        let failed = false;
        busy = true;
        update();
        try {
            const next = await core.chooseReviewEdit(scope.repositoryId, reviewId, id);
            if (!live(token)) return;
            const record = validate(next);
            confirmReviewChange(record, reviewId, id, 'choose', result.revision);
            result = record;
            chosen = 'Alternative selected, not applied. Accept it to apply it and dismiss the competing alternatives.';
        } catch (error) {
            if (live(token)) { chosen = message(error); failed = true; }
        } finally {
            if (live(token)) {
                render(modalChoice && suggestionDialog.open);
                busy = false;
                update();
                if (!modalChoice || !resumeSuggestion([id], chosen, failed, !failed)) focusCard(position, chosen, failed);
            }
        }
    }
    function openScope(override?: ReviewScope, recapture?: () => Promise<CapturedLibraryScope>, automatic = false) {
            if (disposed)
                return;
            if (recoveringStartup) {
                if (scope) { suspended = false; element.hidden = false; hooks.visibilityChanged?.(true); update(); title.focus({preventScroll: true}); }
                return;
            }
            if (!element.hidden) {
                untuck();
                update();
                title.focus();
                return;
            }
            const captured = override ?? hooks.capture();
            scope = captured ? { ...captured, snapshots: captured.snapshots.map(s => ({ ...s })) } : null;
            recaptureLibrary = recapture ?? null;
            selectedPaths = new Set(scope?.targetPaths ?? scope?.snapshots.map(s => s.path) ?? []);
            useSelection = Boolean(scope?.selectedRange);
            preparedRequest = null;
            reviewerIds = ['contextual'];
            contextNote = '';
            noteOpen = false;
            coverage = [];
            view = 'setup';
            batchPreview.replaceChildren();
            savedRecords = [];
            renderSaved();
            suspended=false; element.hidden = false; hooks.visibilityChanged?.(true);
            retry.hidden = true;
            say('');
            sources.replaceChildren();
            sourceSignature = '';
            preview.open = false;
            if (!workflowMode)
                scope?.snapshots.forEach(s => { const text = el('pre', s.source, 'question-text'); text.tabIndex = 0; sources.append(el('h3', s.path), text); });
            if (!core.requestReview)
                say('Heinlein Review is unavailable in this native host.', 'warning');
            scopeCards_();
            settings();
            if (workflowMode && !automatic)
                void configureWorkflow();
            update();
            if (!automatic) void configure();
            title.focus({ preventScroll: true });
        }
    /** True when every unfinished call is merely queued for a later batch: nothing failed, was cancelled or errored. */
    function continuesAutomatically(answer: ReviewResult | null | undefined): boolean {
        const calls = answer?.workflow?.coverage;
        if (!calls || calls.some(c => c.status === 'failed' || c.status === 'cancelled' || c.error)) return false;
        const remaining = calls.filter(c => c.status !== 'completed');
        return remaining.length > 0 && remaining.every(c => c.status === 'queued' || c.status === 'notRun');
    }
    /** Send the remaining queued batches one after another. Returns null when a batch made no progress. */
    async function continueQueuedBatches(answer: ReviewResult | undefined, token: number): Promise<ReviewResult | undefined | null> {
        // Native dispatch already retries transient chunk failures up to three attempts.
        // Stop after exhaustion; explicit continuation can retry failed chunks.
        while (live(token) && continuesAutomatically(answer)) {
            const completed = answer!.workflow!.coverage.filter(c => c.status === 'completed').length;
            answer = await submit(true);
            if (!answer || !live(token)) return answer;
            if ((answer.workflow?.coverage.filter(c => c.status === 'completed').length ?? 0) <= completed) {
                say('Review stopped because the next batch made no progress. Completed calls are saved.', 'warning');
                return null;
            }
        }
        return answer;
    }
    /** Run review: send the first batch, then keep sending queued batches until every call has run or one fails. */
    async function runReview() {
        if (!workflowMode || !core.continueReview) { await submit(); return; }
        if (disposed || pending || busy || automaticRunning) return;
        automaticRunning = true;
        const token = generation;
        let completedSuccessfully = false;
        update();
        try {
            // Each batch's own result message already says ready or incomplete.
            const answer = await continueQueuedBatches(await submit(), token);
            completedSuccessfully = Boolean(live(token) && answer?.workflow?.coverage.every(c => c.status === 'completed'));
        } catch (error) {
            if (live(token)) say(message(error), 'warning');
        } finally {
            if (live(token)) { automaticRunning = false; update(); if (completedSuccessfully) returnToInlineSuggestions(); }
        }
    }
    async function reviewChapter() {
        if (disposed || pending || busy || automaticRunning) { show(); return; }
        clear();
        // Avoid independent setup requests racing this single automatic run.
        openScope(undefined, undefined, true);
        automaticRunning = true;
        let completedSuccessfully = false;
        const token = generation;
        update();
        try {
            if (scope?.scope !== 'chapter') await captureChapter();
            if (!live(token)) return;
            if (scope?.scope !== 'chapter') { say('Open a chapter before running Review chapter. Nothing was sent.', 'warning'); return; }
            const [loaded] = await Promise.all([configureWorkflow(), configure()]);
            if (!live(token) || !loaded) return;
            if (!workflowMode || !core.continueReview) {
                say('Review chapter is unavailable in this native host. Update Heinlein Studio.', 'warning'); return;
            }
            if (!ready()) {
                say(`Connect ${who()} with a selected model to run Review chapter.`, 'warning');
                return;
            }
            const allReviewers = [...new Set(['mechanical', 'contextual', ...customReviewers.map(r => r.id)])];
            if (allReviewers.some(id => !definitions.some(d => d.id === id))) {
                say('Chapter reviewers could not be loaded. Nothing was sent.', 'warning'); return;
            }
            reviewerIds = allReviewers;
            settings();
            if (scopeProblem()) { say(scopeProblem()!, 'warning'); return; }
            await prepareBatch();
            if (!live(token) || !preparedRequest) return;
            const answer = await continueQueuedBatches(await submit(), token);
            if (!live(token) || !answer) return;
            if (answer.workflow?.coverage.some(c => c.id === 'consolidation' && c.status === 'completed') &&
                answer.readingFeedback?.some(entry => entry.coverageId === 'consolidation')) {
                completedSuccessfully = answer.workflow.coverage.every(call => call.status === 'completed');
                if (!hooks.rail) {
                    show();
                    const feedback = edits.querySelector<HTMLElement>('.review-reading-feedback');
                    if (feedback) { feedback.tabIndex = -1; feedback.focus(); feedback.scrollIntoView?.({block: 'start'}); }
                }
                say('Chapter review complete. Consolidated feedback is open. Choose Review assessment for individual passes.');
            } else {
                say(authenticationFailed() ? 'Chapter review paused: ChatGPT authorization failed. Reconnect the same account to resume; completed assessments are saved.' : 'Chapter review incomplete. Completed passes are saved. Check the call details before continuing.', 'warning');
            }
        } catch (error) {
            if (live(token)) say(message(error), 'warning');
        } finally {
            if (live(token)) { automaticRunning = false; update(); if (completedSuccessfully) returnToInlineSuggestions(); }
        }
    }
    /** Resume durable jobs only after their project opens. Native continuation validates
     * the original capture, account/model and single-review permit before sending. */
    async function recoverOutstanding(repositoryId: string, projectKey = repositoryId) {
        if (disposed || pending || busy || automaticRunning || !workflowMode || !core.listReviews || !core.continueReview) return;
        const token = generation;
        // Startup has no visible pane yet. Keep the existing hidden-review lifetime
        // guard active without opening Editors or moving the author's focus.
        suspended = true;
        recoveringStartup = true;
        const liveHere = () => live(token);
        automaticRunning = true;
        update();
        let attempted = 0, finished = 0, attention = 0;
        const problems: string[] = [];
        let firstAttention: ReviewResult | null = null;
        let lastRequest: string | null = null;
        try {
            const records = await core.listReviews(repositoryId);
            if (!liveHere()) return;
            // Cancel is an explicit stop, not a crash. Permanent/provider-output errors
            // also need an author's decision rather than repeated automatic usage.
            const jobs = records.filter(record => {
                const calls = record.workflow?.coverage;
                return record.schemaVersion === 2 && calls?.length &&
                    !recoveredJobs.has(`${projectKey}:${record.reviewId}`) &&
                    calls.some(call => call.status !== 'completed') &&
                    calls.every(call => call.status === 'completed' ||
                        (!call.error && ['queued', 'notRun', 'running'].includes(call.status)) ||
                        (call.status === 'failed' && (retryableCall(call.error) ||
                            (call.id === 'consolidation' && call.error === 'incompleteReview')))) &&
                    calls.some(call => ['queued', 'notRun', 'running'].includes(call.status) ||
                        (call.status === 'failed' && retryableCall(call.error)));
            });
            if (!jobs.length) return;
            await configure();
            if (!liveHere()) return;
            for (const saved of jobs) {
                if (!liveHere()) return;
                recoveredJobs.add(`${projectKey}:${saved.reviewId}`);
                attempted++;
                // No recapture or fresh review: the native store owns the original text
                // and reviewer definitions. Empty UI snapshots cannot mint edit authority.
                scope = {repositoryId, scope: saved.scope, label: saved.workflow!.sources.filter(s => !s.readOnly).map(s => s.path).join(', ') || 'Saved review', snapshots: []};
                suspended = element.hidden;
                recaptureLibrary = null;
                preparedRequest = null;
                selectedPaths = new Set(saved.workflow!.sources.filter(s => !s.readOnly).map(s => s.path));
                coverage = saved.workflow!.coverage;
                definitions = saved.workflow!.definitions.map(d => d.definition);
                result = validate(saved);
                lastRequest = `recovery:${saved.reviewId}`;
                savedRecords = records;
                view = 'results';
                render();
                const problem = hooks.recoveryUnavailable?.() ?? (!ready() ? `Reconnect ${saved.model.startsWith('claude-') ? 'Claude' : 'ChatGPT'} to finish saved reviews.` :
                    saved.workflow!.accountId !== config!.activeAccountId || saved.model !== config!.model ? (saved.model.startsWith('claude-') ? 'Choose Claude with the original API key and model to finish this saved review.' : 'Select the original ChatGPT account and model to finish this saved review.') : null);
                if (problem) {
                    problems.push(problem);
                    firstAttention ??= result;
                    attention++;
                    lastRequest = `recovery:${saved.reviewId}`;
                    background.start(lastRequest, scope.label, coverage.length);
                    background.finish(lastRequest, 'attention', `${problem} Completed results are saved.`);
                    say(problem, 'warning');
                    continue;
                }
                let answer: ReviewResult | undefined = result;
                let previous = coverage.filter(c => c.status === 'completed').length;
                do {
                    const unavailable = hooks.recoveryUnavailable?.();
                    if (unavailable) { problems.push(unavailable); break; }
                    answer = await submit(true);
                    if (!liveHere()) return;
                    if (!answer) { if (status.textContent) problems.push(status.textContent); break; }
                    lastRequest = answer.requestId;
                    const calls = answer.workflow!.coverage;
                    const completed = calls.filter(c => c.status === 'completed').length;
                    if (completed === calls.length) { finished++; break; }
                    // Native dispatch already retries transient errors. Recovery makes
                    // one attempt, then stops on exhaustion or lack of forward progress.
                    if (completed <= previous || calls.some(c => c.error || !['completed', 'queued', 'notRun'].includes(c.status))) {
                        const failed = calls.find(c => c.error);
                        problems.push(failed ? callFailure(failed.error) : 'The next batch made no progress.');
                        break;
                    }
                    previous = completed;
                } while (liveHere());
                if (!answer?.workflow?.coverage.every(c => c.status === 'completed')) { firstAttention ??= result; attention++; }
            }
            if (liveHere() && attempted) {
                // The notification opens a job that actually needs attention, even
                // when a later independent job completed successfully.
                if (firstAttention) {
                    result = firstAttention;
                    scope = {repositoryId, scope: result.scope, label: result.workflow!.sources.filter(s => !s.readOnly).map(s => s.path).join(', ') || 'Saved review', snapshots: []};
                    coverage = result.workflow!.coverage;
                    definitions = result.workflow!.definitions.map(d => d.definition);
                    selectedPaths = new Set(result.workflow!.sources.filter(s => !s.readOnly).map(s => s.path));
                    lastRequest = `recovery:${result.reviewId}`;
                    render();
                }
                const note = attention ? `${plural(finished, 'saved review')} finished; ${attention} ${attention === 1 ? 'needs' : 'need'} attention. Completed results are preserved. ${[...new Set(problems)].slice(0, 3).join(' ')}` : `${plural(finished, 'interrupted review')} finished. Completed results and decisions were kept.`;
                say(note, attention ? 'warning' : 'note');
                hooks.announce?.(note);
                // Replace the last batch notification with the overall recovery result.
                if (lastRequest && scope) {
                    background.start(lastRequest, scope.label, null);
                    background.finish(lastRequest, attention ? 'attention' : 'complete', note);
                }
            }
        } catch (error) {
            if (liveHere()) {
                say(message(error), 'warning');
                hooks.announce?.(`Saved reviews could not be resumed: ${message(error)}`);
            }
        } finally {
            if (token === generation && !disposed) { recoveringStartup = false; automaticRunning = false; update(); }
        }
    }
    function hide() { closeSuggestion(); suspended=Boolean(scope); element.hidden=true; toggleMenu(false); hooks.visibilityChanged?.(false); background.setVisible(false); }
    function show(refresh = true) { packet?.refresh(); if (scope && element.hidden && !disposed) {suspended=false; element.hidden=false; element.classList.remove('review-tucked'); hooks.visibilityChanged?.(true); update(); if (!pending && !recoveringStartup && !ready()) void configure(); title.focus({preventScroll:true});} else openScope();
        if (refresh && view === 'results' && !recoveringStartup) void refreshResult(true);
    }
    const keepWriting = button('Keep writing', () => { hide();hooks.closePane?.(); hooks.focusEditor(); });
    keepWriting.className = 'review-keep-writing';
    footActions.prepend(keepWriting);
    const outside = (event: PointerEvent) => {
        if (hooks.headerTabs && pending && !element.hidden && event.target instanceof Node && !element.contains(event.target)) { hide(); hooks.closePane?.(); hooks.focusEditor(); }
    };
    function showInvalidatedMarks() {
        markStatus.dataset.marked = '0';
        legend.hidden = true;
        markNote.hidden = false;
        markNote.textContent = 'Highlights are off because the open text changed. Save your text, then choose Refresh review under More review actions to show the ones that still match.';
        update();
    }
    document.addEventListener('pointerdown', outside, true);
    return { element, async openSaved(id:string) { if(pending||busy||automaticRunning){show();return false;} if(!scope)openScope();if(!scope)return false;show(false);return reopenSaved(id); }, activityElement: background.element, reviewChapter, recoverOutstanding, show, hide,
        documentChanged() { if (pending || result || recoveringStartup) hide(); else clear(); }, visible:()=>!element.hidden&&!element.classList.contains('review-tucked'), open: () => openScope(), librarySupported: workflowMode, openLibrary: (captured: ReviewScope, recapture: () => Promise<CapturedLibraryScope>) => { if (pending) { show(); say('A review is already running. Wait for it or cancel it before starting another.'); return; } if (workflowMode) { clear(); openScope(captured, recapture); } }, clear, stateChanged: update,
        /** Places the host's library picker entry among the scope choices. Its own handler and guards stay with the host. */
        adoptLibraryEntry(node: HTMLElement) {
            libraryEntry = node;
            node.classList.add('review-scope-card', 'review-scope-more');
            const text = el('span', '', 'review-scope-text');
            text.append(el('span', 'Several scenes…', 'review-scope-name'), el('span', 'Pick from the library; unchecked scenes are context', 'review-scope-detail'));
            node.replaceChildren(text);
            scopeCards_();
        },
        // Only shows the card. It never applies, rejects or chooses, and a competing group stays unchosen.
        openSuggestion(id: string) {
            if (disposed || !result) return false;
            closeSuggestion();
            const item = [...edits.querySelectorAll<HTMLElement>('.review-edit')].find(n => n.dataset.findingId === id);
            const box = item?.closest<HTMLElement>('.review-card');
            if (!box) return false;
            dialogReturn = document.activeElement instanceof HTMLElement ? document.activeElement : null;
            const selection = document.getSelection();
            dialogSelection = selection?.rangeCount ? selection.getRangeAt(0).cloneRange() : null;
            dialogCards = pendingSuggestionCards();
            const index = dialogCards.indexOf(box);
            if (index < 0) return false;
            showSuggestionCard(index);
            document.body.append(suggestionDialog);
            suggestionDialog.showModal();
            followAnchor(true);
            // Opened from a visible highlight, so it is already on screen; do not scroll the text under the writer.
            anchorDialog(false);
            dialogClose.focus({preventScroll: true});
            return true;
        },
        marksInvalidated() {
            if (result && result.edits.some(waiting)) {
                marksInvalidatedByTyping = true;
                showInvalidatedMarks();
            }
        }, destroy() { clear(); disposed = true; document.removeEventListener('pointerdown', outside, true); background.destroy(); element.remove(); } };
}
