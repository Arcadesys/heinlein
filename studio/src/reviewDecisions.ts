import type {LocalCore, ProposalOutcome, ReviewResult} from './localCore';
import {waiting} from './reviewComparison';

export function checkReviewVersion(record: ReviewResult, reviewId: string, revision = 0) {
  if (record.reviewId !== reviewId || (record.revision ?? 0) < revision)
    throw new Error('The saved review changed identity or moved backwards. Its displayed decisions were preserved.');
}

/** A host call resolving is insufficient evidence that the requested decision was recorded. */
export function confirmReviewChange(record: ReviewResult, reviewId: string, editId: string, change: 'choose' | 'reject', revision?: number) {
  checkReviewVersion(record, reviewId, revision);
  const edit = record.edits.find(item => item.id === editId);
  if (!edit || (change === 'reject' ? edit.status !== 'rejected' : !edit.selected || !waiting(edit))) {
    throw new Error('The saved review did not confirm this decision. Refresh the review before trying again.');
  }
}

interface DecisionContext {
  repositoryId: string;
  review: ReviewResult;
  live(): boolean;
  guard(): string | null;
  validate(record: ReviewResult): ReviewResult;
  updated(record: ReviewResult): void;
  approveReview?(run: () => Promise<ProposalOutcome | null>, guard: () => string | null): Promise<ProposalOutcome | null>;
  reviewProposal(id: string, guard: () => string | null): Promise<void>;
}

/** Publish each confirmed change so a failure halfway through a group preserves earlier decisions. */
export async function decideReview(core: LocalCore, context: DecisionContext, ids: string[], accept: boolean) {
  const {repositoryId, review, live, guard, validate, updated} = context;
  const {reviewId} = review;
  const editId = ids[0];
  if (!accept) {
    if (!core.rejectReviewEdit) throw new Error('Review rejection is unavailable in this native host.');
    let current = review;
    for (const id of ids) {
      const edit = current.edits.find(item => item.id === id);
      if (!edit) throw new Error('The suggestion is missing. Refresh the review before trying again.');
      if (edit.status === 'rejected') continue;
      if (!waiting(edit)) throw new Error('This suggestion has changed. Refresh the review before trying again.');
      const response = await core.rejectReviewEdit(repositoryId, reviewId, id);
      if (!live()) return null;
      const next = validate(response);
      confirmReviewChange(next, reviewId, id, 'reject', current.revision);
      current = next;
      updated(current);
    }
    return null;
  }

  let outcome: ProposalOutcome | null = null;
  if (!core.getReview) throw new Error('Review acceptance is unavailable in this native host.');
  if (review.schemaVersion === 2) {
    if (!core.approveReviewEdit) throw new Error('Native review approval is unavailable.');
    const run = () => core.approveReviewEdit!(repositoryId, reviewId, editId);
    outcome = context.approveReview ? await context.approveReview(run, guard) : await run();
  } else {
    if (!core.prepareReviewEdit) throw new Error('Review acceptance is unavailable in this native host.');
    const proposal = await core.prepareReviewEdit(repositoryId, reviewId, editId);
    if (!live()) return null;
    const stale = guard();
    if (stale) throw new Error(stale);
    await context.reviewProposal(proposal.proposalId, guard);
  }
  if (!live()) return null;
  const response = await core.getReview(repositoryId, reviewId);
  if (!live()) return null;
  const next = validate(response);
  checkReviewVersion(next, reviewId, review.revision);
  if (!next.edits.some(edit => edit.id === editId))
    throw new Error('The saved review does not match this suggestion. Check the scene and History before retrying.');
  updated(next);
  return outcome;
}
