/** Keep in-app moves out of the operating system's file-drop handler. */
export interface LibraryDragSource {id: string; kind: 'scene' | 'group'}
export interface LibraryDropTarget {
  parentId: string | null; beforeId: string | null;
  marker: HTMLElement; side: 'before' | 'after' | 'inside'; label: string;
  /** Cards in a row: the landing mark stands upright at the side of the card. */
  upright?: boolean;
  /** The destination alone, in a few words, for the sheet in the writer's hand. */
  place: string;
}
/** What the lifted sheet shows while it travels. */
export interface LibraryDragSheet {title: string; detail: string; row: HTMLElement | null}
interface Options<T> {
  describe(source: LibraryDragSource): LibraryDragSheet;
  begin(source: LibraryDragSource): T | null;
  resolve(source: LibraryDragSource, x: number, y: number): LibraryDropTarget | null;
  drop(source: LibraryDragSource, target: LibraryDropTarget, guard: T): void;
  announce(message: string): void;
  /** Screen position where a pinned footer begins, if there is one. */
  foot?(): number | undefined;
}
export function libraryPointerDrag<T>(root: HTMLElement, options: Options<T>) {
  let pending: {button: HTMLElement; source: LibraryDragSource; guard: T; pointerId: number; x: number; y: number; startX: number; startY: number; active: boolean} | null = null;
  let target: LibraryDropTarget | null = null;
  let mark: HTMLElement | null = null, lifted: HTMLElement | null = null;
  let held: {sheet: HTMLElement; place: HTMLElement; bar: HTMLElement} | null = null;
  let scrolledTo = -1;
  let frame: number | undefined, suppressClick = false, lastLabel = '';
  function unmark() {
    mark?.classList.remove('sheet-drop-inside'); mark = null; if (held) held.bar.hidden = true;
  }
  /** Lift a copy out of the list. The list keeps an empty, dashed place, so no row shifts under the pointer. */
  function lift(source: LibraryDragSource) {
    const {title, detail, row} = options.describe(source);
    const make = (className: string, text = '') => { const node = document.createElement('div'); node.className = className; node.textContent = text; return node; };
    const sheet = make('sheet-held'), place = make('sheet-held-place'), bar = make('sheet-drop-bar');
    sheet.append(make('sheet-held-title', title), make('sheet-held-detail', detail), place);
    // The spoken version goes through announce(); these are pictures of it.
    sheet.setAttribute('aria-hidden', 'true'); bar.setAttribute('aria-hidden', 'true'); bar.hidden = true;
    // An open modal (the narrow-screen navigator) sits above <body>, so stay inside it.
    (root.closest('dialog[open]') ?? document.body).append(sheet, bar);
    held = {sheet, place, bar}; lifted = row; row?.classList.add('sheet-lifted');
  }
  function letGo() {
    held?.sheet.remove(); held?.bar.remove(); held = null; lifted?.classList.remove('sheet-lifted'); lifted = null;
  }
  function carry() {
    if (!pending || !held) return;
    // Beside the pointer and clear of the landing bar, so the place it will land stays in sight.
    const {sheet, bar} = held, width = sheet.offsetWidth, height = sheet.offsetHeight;
    const box = bar.hidden ? null : bar.getBoundingClientRect(), upright = bar.classList.contains('is-upright') ? box : null, mark = upright ? null : box;
    let x = Math.max(pending.x, upright?.right ?? 0) + 18;
    if (x + width + 8 > innerWidth) x = upright ? Math.min(pending.x, upright.left) - width - 18 : innerWidth - width - 8;
    const below = Math.max(pending.y, mark?.bottom ?? 0) + 18, above = Math.min(pending.y, mark?.top ?? Infinity) - height - 18;
    const y = below + height + 8 > innerHeight ? above : below;
    sheet.style.left = `${Math.max(8, x)}px`; sheet.style.top = `${Math.max(8, y)}px`;
  }
  function locate() {
    if (!pending?.active) return;
    unmark(); target = options.resolve(pending.source, pending.x, pending.y);
    if (held) held.place.textContent = target?.place ?? 'Not over a place yet';
    if (!target) { lastLabel = ''; carry(); return; }
    if (target.side === 'inside') { mark = target.marker; mark.classList.add('sheet-drop-inside'); }
    else if (held) {
      const b = target.marker.getBoundingClientRect(), {bar} = held; bar.hidden = false;
      bar.classList.toggle('is-upright', Boolean(target.upright));
      if (target.upright) {
        // In the middle of the gap, whose width is the list item's own padding.
        const gap = b.left - (target.marker.parentElement?.getBoundingClientRect().left ?? b.left);
        bar.style.left = `${target.side === 'before' ? b.left - gap : b.right + gap}px`; bar.style.width = '';
        // A card can run under the edges of the scrolling area; its mark must not.
        const view = root.parentElement?.getBoundingClientRect() ?? b, top = Math.max(b.top, view.top), bottom = Math.min(b.bottom, view.bottom, options.foot?.() ?? Infinity);
        bar.style.top = `${top}px`; bar.style.height = `${Math.max(0, bottom - top)}px`;
      } else { bar.style.left = `${b.left}px`; bar.style.width = `${b.width}px`; bar.style.top = `${target.side === 'before' ? b.top : b.bottom}px`; bar.style.height = ''; }
    }
    carry();
    if (target.label !== lastLabel) { lastLabel = target.label; options.announce(`${target.label}. Release to move; Escape cancels.`); }
  }
  function scrollFrame() {
    if (!pending?.active) return;
    for (let node: HTMLElement | null = pending.button.parentElement; node; node = node.parentElement) {
      if (node.scrollHeight <= node.clientHeight || !/auto|scroll/.test(getComputedStyle(node).overflowY)) continue;
      const b = node.getBoundingClientRect();
      if (pending.x >= b.left && pending.x <= b.right) {
        // A pinned footer covers the foot of the list, so scrolling starts just above it.
        const foot = Math.min(b.bottom, options.foot?.() ?? b.bottom);
        const dy = pending.y < b.top + 40 ? -8 : pending.y > foot - 40 ? 8 : 0, before = node.scrollTop;
        if (dy) node.scrollTop += dy;
        // Re-aim after any scroll, the wheel's too: the list has moved under a still pointer.
        if (node.scrollTop !== before || node.scrollTop !== scrolledTo) { scrolledTo = node.scrollTop; locate(); }
      }
      break;
    }
    frame = requestAnimationFrame(scrollFrame);
  }
  function cancel() {
    if (frame !== undefined) { cancelAnimationFrame(frame); frame = undefined; }
    const old = pending; pending = null; target = null; lastLabel = ''; unmark(); letGo();
    if (old) { old.button.style.cursor = 'grab'; try { if (old.button.hasPointerCapture(old.pointerId)) old.button.releasePointerCapture(old.pointerId); } catch { /* Source was refreshed. */ } }
  }
  function down(e: PointerEvent) {
    if (e.button !== 0 || !['mouse', 'pen'].includes(e.pointerType)) return;
    // The ⋯ menu and the summary button sit on the sheet but are controls of their own.
    if (e.target instanceof Element && e.target.closest('.row-menu, .card-summary-edit')) return;
    const button = e.target instanceof Element ? e.target.closest<HTMLElement>('[data-library-drag-id]') : null;
    if (!button || !root.contains(button)) return;
    cancel(); suppressClick = false;
    const source = {id: button.dataset.libraryDragId!, kind: button.dataset.libraryDragKind as LibraryDragSource['kind']};
    const guard = options.begin(source); if (guard === null) return;
    pending = {button, source, guard, pointerId: e.pointerId, x: e.clientX, y: e.clientY, startX: e.clientX, startY: e.clientY, active: false};
    button.setPointerCapture(e.pointerId);
  }
  function move(e: PointerEvent) {
    if (!pending || e.pointerId !== pending.pointerId) return;
    pending.x = e.clientX; pending.y = e.clientY;
    if (!pending.active) {
      if (Math.hypot(pending.x - pending.startX, pending.y - pending.startY) < 6) return;
      pending.active = true; pending.button.style.cursor = 'grabbing'; pending.button.focus({preventScroll: true}); lift(pending.source); frame = requestAnimationFrame(scrollFrame);
    }
    e.preventDefault(); locate();
  }
  function up(e: PointerEvent) {
    if (!pending || e.pointerId !== pending.pointerId) return;
    if (!pending.active) { cancel(); return; }
    e.preventDefault(); e.stopPropagation(); locate();
    const old = pending, destination = target; suppressClick = true; cancel();
    if (destination) options.drop(old.source, destination, old.guard); else options.announce('Move canceled. Nothing changed.');
  }
  function click(e: MouseEvent) { if (suppressClick) { suppressClick = false; e.preventDefault(); e.stopImmediatePropagation(); } }
  function escape(e: KeyboardEvent) { if (e.key === 'Escape' && pending) { e.preventDefault(); suppressClick = pending.active; cancel(); options.announce('Move canceled. Nothing changed.'); } }
  function lost(e: PointerEvent) { if (pending?.pointerId === e.pointerId) cancel(); }
  root.addEventListener('pointerdown', down); root.addEventListener('pointermove', move); root.addEventListener('pointerup', up);
  root.addEventListener('pointercancel', lost); root.addEventListener('lostpointercapture', lost); root.addEventListener('click', click, true); root.addEventListener('keydown', escape);
  return {
    bind(button: HTMLElement, source: LibraryDragSource) { button.draggable = false; button.dataset.libraryDragId = source.id; button.dataset.libraryDragKind = source.kind; button.style.cursor = 'grab'; },
    cancel,
    destroy() { cancel(); root.removeEventListener('pointerdown', down); root.removeEventListener('pointermove', move); root.removeEventListener('pointerup', up); root.removeEventListener('pointercancel', lost); root.removeEventListener('lostpointercapture', lost); root.removeEventListener('click', click, true); root.removeEventListener('keydown', escape); },
  };
}
