import {EditorView} from '@codemirror/view';
import type {RepositorySession, ReviewEdit} from './localCore';
import type {SessionHost, createDocumentSession} from './documentSession';
import type {AnchorRect} from './suggestionPlacement';
import {computeReviewMarks, reviewMarksIn, type ReviewMarkInput, type ReviewMarkTarget} from './reviewMarks';
import {reviewJump} from './selectionHint';

interface PageContext {
  /** The editor the writer is typing in now, scene or chapter or standalone draft. */
  writer(): EditorView | null;
  /** The mounted manuscript editor that carries review highlights. */
  markedView(): EditorView | null;
  repository(): RepositorySession | null;
  targets(): ReviewMarkTarget[] | null;
  showDocument(path: string): Promise<boolean>;
  showSource(): void;
}

/**
 * Connects the Review panel to the page. It reads highlight geometry and moves the
 * selection to a reviewed passage. It never changes the manuscript text.
 */
export function createReviewPageBridge(
  host: Pick<SessionHost, 'dirty' | 'selecting' | 'structuralBusy' | 'standalone' | 'repositoryDetached'>,
  docSession: Pick<ReturnType<typeof createDocumentSession>, 'recoveryPending'>,
  page: PageContext,
) {
  /** A review belongs to the open project only when its repository and project key agree. */
  function owns(input: Pick<ReviewMarkInput, 'repositoryId' | 'projectKey'>) {
    const session = page.repository();
    return input.repositoryId === session?.id && (!input.projectKey || !session.projectKey || input.projectKey === session.projectKey);
  }
  function busy() {
    return host.dirty || host.selecting || host.structuralBusy || docSession.recoveryPending || (!host.standalone?.active && host.repositoryDetached);
  }
  async function jumpToEdit(input: ReviewMarkInput, edit: ReviewEdit) {
    if (!owns(input) || busy()) return false;
    if (!page.targets()?.some(target => target.path === edit.path) && !(await page.showDocument(edit.path))) return false;
    const target = page.writer();
    const targets = page.targets();
    if (!target || !targets || !owns(input)) return false;
    const doc = target.state.doc;
    const mark = (await computeReviewMarks(input, targets)).find(candidate => candidate.id === edit.id);
    // A late answer must not move the selection in a different editor or a changed document.
    if (!mark || target !== page.writer() || target.state.doc !== doc || !owns(input)) return false;
    page.showSource();
    target.dispatch({selection: {anchor: mark.from, head: mark.to}, effects: reviewJump.of(null), scrollIntoView: true});
    return true;
  }
  // Geometry only: reads where a highlight is drawn, never moves the selection or the text.
  function anchorFor(id: string): AnchorRect | null {
    const view = page.markedView();
    const mark = view && reviewMarksIn(view.state).find(candidate => candidate.id === id);
    if (!view || !mark) return null;
    const start = view.coordsAtPos(mark.from, 1);
    const end = view.coordsAtPos(mark.to, -1) ?? start;
    if (!start || !end) return null;
    // A highlight wrapping lines points at its first line, where the reader's eye starts.
    const sameLine = Math.abs(end.top - start.top) < 2;
    return {left: start.left, right: sameLine ? Math.max(end.right, start.left + 2) : start.left + 2, top: start.top, bottom: sameLine ? end.bottom : start.bottom};
  }
  function revealSuggestion(id: string) {
    const view = page.markedView();
    const mark = view && reviewMarksIn(view.state).find(candidate => candidate.id === id);
    if (view && mark) view.dispatch({effects: EditorView.scrollIntoView(mark.from, {y: 'center'})});
  }
  return {
    owns,
    jumpToEdit,
    anchorFor,
    revealSuggestion,
    suggestionScroller: () => page.markedView()?.scrollDOM ?? null,
  };
}
