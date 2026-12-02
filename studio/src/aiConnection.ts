import type {QuestionStatus} from './localCore';

/** True when an AI account is connected and ready, so Ask and Suggest revision are worth showing. */
export function aiConnectionReady(status: QuestionStatus | null | undefined): boolean {
  if (!status || !status.configured || status.signInPending) return false;
  if (status.provider === 'anthropic') return Boolean(status.claude?.configured);
  return status.accounts.some(account => account.id === status.activeAccountId && account.signedIn && account.planEnabled);
}
