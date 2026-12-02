import {describe, expect, it} from 'vitest';
import {aiConnectionReady} from './aiConnection';
import type {QuestionStatus} from './localCore';

describe('AI connection readiness', () => {
  it('treats only a signed-in, ready account as connected', () => {
    const base: QuestionStatus = {configured: true, model: 'm', message: '', accounts: [{id: 'a', label: 'A', signedIn: true, planEnabled: true}], activeAccountId: 'a', models: [], selectedModel: 'm', signInPending: false, generation: 1, usageLimited: false};
    expect(aiConnectionReady(base)).toBe(true);
    expect(aiConnectionReady({...base, configured: false})).toBe(false);
    expect(aiConnectionReady({...base, signInPending: true})).toBe(false);
    expect(aiConnectionReady({...base, accounts: [{id: 'a', label: 'A', signedIn: false, planEnabled: true}]})).toBe(false);
    expect(aiConnectionReady({...base, provider: 'anthropic', claude: {configured: true, active: true, keyHint: '1234', models: [], selectedModel: null}})).toBe(true);
    expect(aiConnectionReady({...base, provider: 'anthropic', claude: null})).toBe(false);
    expect(aiConnectionReady(null)).toBe(false);
  });
});
