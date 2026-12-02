// @vitest-environment jsdom
import {afterEach, describe, expect, it, vi} from 'vitest';
import {adoptTitle, installTooltips, placeTip} from './tooltip';

let tips: ReturnType<typeof installTooltips> | null = null;
afterEach(() => { tips?.destroy(); tips = null; document.body.replaceChildren(); vi.useRealTimers(); });
const tip = () => document.querySelector<HTMLElement>('.heinlein-tooltip')!;

describe('readable tooltips', () => {
  it('moves title to data-tip and keeps it for screen readers', () => {
    const labelled = document.createElement('button'); labelled.textContent = 'Save'; labelled.title = 'Save now (Cmd/Ctrl+S)';
    const icon = document.createElement('button'); icon.title = 'Larger text';
    expect(adoptTitle(labelled)).toBe('Save now (Cmd/Ctrl+S)');
    expect(labelled.hasAttribute('title')).toBe(false); expect(labelled.getAttribute('aria-description')).toBe('Save now (Cmd/Ctrl+S)');
    adoptTitle(icon); expect(icon.getAttribute('aria-label')).toBe('Larger text');
  });
  it('shows on hover after a short delay and hides on Escape', () => {
    vi.useFakeTimers(); tips = installTooltips();
    const control = document.createElement('button'); control.textContent = 'Review changes'; control.title = 'All revisions'; document.body.append(control);
    control.dispatchEvent(new Event('pointerover', {bubbles: true}));
    expect(tip().hidden).toBe(true); vi.advanceTimersByTime(400);
    expect(tip().hidden).toBe(false); expect(tip().textContent).toBe('All revisions');
    expect(tip().getAttribute('role')).toBe('tooltip'); expect(control.getAttribute('aria-describedby')).toBe(tip().id);
    document.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape'}));
    expect(tip().hidden).toBe(true); expect(control.hasAttribute('aria-describedby')).toBe(false);
  });
  it('shows at once on keyboard focus', () => {
    tips = installTooltips();
    const control = document.createElement('button'); control.textContent = 'Split'; control.title = 'Split scene at cursor'; document.body.append(control);
    control.focus();
    expect(tip().hidden).toBe(false); expect(tip().textContent).toBe('Split scene at cursor');
    control.blur(); expect(tip().hidden).toBe(true);
  });
  it('never covers its control and stays in the window', () => {
    const anchor = {top: 100, bottom: 140, left: 900, right: 1000, width: 100, height: 40, x: 900, y: 100} as DOMRect;
    expect(placeTip(anchor, {width: 300, height: 50}, {width: 1000, height: 800})).toEqual({top: 148, left: 692});
    expect(placeTip({...anchor, top: 740, bottom: 780} as DOMRect, {width: 300, height: 50}, {width: 1000, height: 800}).top).toBe(682);
  });
});
