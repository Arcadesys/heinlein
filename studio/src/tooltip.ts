// Readable tooltips. The browser's `title` tooltip is small, slow, mouse-only and ignores
// Heinlein's text size, so it barely exists for low-vision or keyboard writers. This replaces
// every `title` in the app with one Heinlein tooltip: rem-sized (it follows Cmd/Ctrl+=),
// high contrast, shown on hover and on keyboard focus, and dismissed with Escape.
// Authors keep writing `element.title = '…'`; the text moves to `data-tip` the first time the
// element is pointed at or focused, and stays available to screen readers as a description.

const SHOW_DELAY_MS = 350;
const GAP_PX = 8;
let installed: {destroy(): void} | null = null;

/** Moves a native `title` into `data-tip` so the browser tooltip never doubles ours. */
export function adoptTitle(element: Element): string | null {
  const title = element.getAttribute('title');
  if (title !== null) {
    element.removeAttribute('title');
    const text = title.trim();
    if (!text) return element.getAttribute('data-tip');
    element.setAttribute('data-tip', text);
    // Keep what screen readers heard from `title`: a name for icon-only controls, otherwise a description.
    const named = element.hasAttribute('aria-label') || element.hasAttribute('aria-labelledby') || (element.textContent ?? '').trim();
    if (!named) element.setAttribute('aria-label', text);
    else if (!element.hasAttribute('aria-description')) element.setAttribute('aria-description', text);
  }
  return element.getAttribute('data-tip');
}

function tipTarget(node: EventTarget | null): HTMLElement | null {
  if (!(node instanceof Element)) return null;
  const target = node.closest<HTMLElement>('[title], [data-tip]');
  // Editor text and form fields keep their own behaviour; tooltips are for controls.
  if (!target || target.closest('.cm-content')) return null;
  return target;
}

/** Places the tip beside its control, never covering it, and inside the window. */
export function placeTip(anchor: DOMRect, tip: {width: number; height: number}, view: {width: number; height: number}) {
  const below = anchor.bottom + GAP_PX;
  const top = below + tip.height <= view.height - GAP_PX ? below : Math.max(GAP_PX, anchor.top - GAP_PX - tip.height);
  const left = Math.max(GAP_PX, Math.min(anchor.left, view.width - tip.width - GAP_PX));
  return {top, left};
}

function keyboardFocus(element: Element) {
  try { return element.matches(':focus-visible'); } catch { return true; }
}

export function installTooltips(root: Document = document) {
  if (installed) return installed;
  const tip = root.createElement('div');
  tip.className = 'heinlein-tooltip'; tip.id = 'heinlein-tooltip'; tip.setAttribute('role', 'tooltip'); tip.hidden = true;
  root.body.append(tip);
  let owner: HTMLElement | null = null; let timer: number | null = null;

  function clearTimer() { if (timer !== null) { clearTimeout(timer); timer = null; } }
  function hide() {
    clearTimer();
    if (owner && owner.getAttribute('aria-describedby') === tip.id) owner.removeAttribute('aria-describedby');
    owner = null; tip.hidden = true;
  }
  function show(target: HTMLElement) {
    const text = adoptTitle(target);
    if (!text || !target.isConnected) { hide(); return; }
    owner = target; tip.textContent = text; tip.hidden = false;
    if (!target.hasAttribute('aria-describedby')) target.setAttribute('aria-describedby', tip.id);
    const box = tip.getBoundingClientRect();
    const {top, left} = placeTip(target.getBoundingClientRect(), box, {width: window.innerWidth, height: window.innerHeight});
    tip.style.top = `${top}px`; tip.style.left = `${left}px`;
  }
  function schedule(target: HTMLElement, delay: number) {
    adoptTitle(target);
    if (owner === target) return;
    hide();
    if (delay <= 0) { show(target); return; }
    timer = window.setTimeout(() => { timer = null; show(target); }, delay);
  }

  const over = (event: Event) => { const target = tipTarget(event.target); if (target) schedule(target, SHOW_DELAY_MS); };
  const out = (event: Event) => {
    const next = (event as MouseEvent).relatedTarget;
    if (owner && next instanceof Node && owner.contains(next)) return;
    if (!owner || !(event.target instanceof Node) || owner.contains(event.target)) hide();
  };
  const focusIn = (event: Event) => {
    const target = tipTarget(event.target);
    // Only keyboard focus: a click already shows the pointer tooltip, or nothing.
    if (target && keyboardFocus(target)) schedule(target, 0); else hide();
  };
  const key = (event: KeyboardEvent) => { if (event.key === 'Escape' && owner) hide(); };
  root.addEventListener('pointerover', over, true);
  root.addEventListener('pointerout', out, true);
  root.addEventListener('focusin', focusIn, true);
  root.addEventListener('focusout', hide, true);
  root.addEventListener('pointerdown', hide, true);
  root.addEventListener('keydown', key, true);
  root.addEventListener('scroll', hide, {capture: true, passive: true});
  window.addEventListener('resize', hide);
  installed = {destroy() {
    hide(); tip.remove();
    root.removeEventListener('pointerover', over, true); root.removeEventListener('pointerout', out, true);
    root.removeEventListener('focusin', focusIn, true); root.removeEventListener('focusout', hide, true);
    root.removeEventListener('pointerdown', hide, true); root.removeEventListener('keydown', key, true);
    root.removeEventListener('scroll', hide, true); window.removeEventListener('resize', hide);
    installed = null;
  }};
  return installed;
}
