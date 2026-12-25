import {withIcon} from './icons';
import {preferenceStorage} from './preferences';
const STORAGE_KEY = 'heinlein-studio-navigation-v1';

/** One non-modal drawer holding the project navigator; closing it retains the live panel and its state. */
export function createNavigationDrawer(panel: HTMLElement, changed: (open: boolean) => void, returnFocus?: () => void) {
  /** The writer has opened or closed the drawer since the chapter strip arrived. Until then the drawer steps aside for it. */
  let chosen = false;
  let open = !window.matchMedia?.('(max-width: 760px)').matches;
  try {
    const saved = JSON.parse(preferenceStorage().getItem(STORAGE_KEY) ?? 'null');
    if (saved && typeof saved.open === 'boolean') { open = saved.open; chosen = saved.v === 2; }
    else {
      const legacy = JSON.parse(preferenceStorage().getItem('heinlein-studio-collapsed-v1') ?? '{}');
      if (legacy?.files === true && legacy?.manuscript === true && legacy?.scenes !== false) open = false;
    }
  } catch { /* Invalid or unavailable storage must not prevent navigation. */ }
  const small=window.matchMedia?.('(max-width:760px)');
  let suspended = false; let focusHidden = false; let narrowSuppressed = false;
  let scrollTop = 0; let scrollLeft = 0; let wasShowing = false;
  const element = document.createElement('nav');
  element.className = 'navigator'; element.setAttribute('aria-label', 'Project navigator');
  const toggle = document.createElement('button'); toggle.type = 'button'; toggle.className = 'navigation-toggle'; toggle.textContent = 'Navigation'; withIcon(toggle, 'navigation');
  toggle.setAttribute('aria-controls', 'navigation-drawer');
  toggle.setAttribute('aria-keyshortcuts', 'Control+\\ Meta+\\');
  const drawer = document.createElement('div'); drawer.id = 'navigation-drawer'; drawer.className = 'navigation-drawer floating-card';
  panel.tabIndex = -1;
  const modal=document.createElement('dialog');modal.className='appearance-dialog navigation-modal';modal.setAttribute('aria-label','Navigation');const back=document.createElement('button');back.type='button';back.textContent='Return to writing';back.addEventListener('click',()=>setOpen(false,true));modal.append(back);
  drawer.append(panel); element.append(toggle, drawer,modal);
  modal.addEventListener('cancel',event=>{event.preventDefault();setOpen(false,true);});
  toggle.addEventListener('click', () => setOpen(!isVisible(), true));
  element.addEventListener('keydown', event => {
    if (event.key === 'Escape' && open && !event.isComposing && !(event.target as HTMLElement).closest?.('details[open].row-menu')) {
      event.preventDefault(); event.stopPropagation(); setOpen(false, true);
    }
  });
  // Escape on the page never closes navigation: it would move the keyboard off the words.
  function isVisible(){return open && !suspended && !focusHidden && !(narrowSuppressed && small?.matches);}
  function render() {
    // Read only while laid out: a hidden drawer reports zero. Keep the author's
    // position across narrow-screen modal moves and suspension for Questions.
    if (wasShowing) {
      scrollTop = panel.scrollTop + (modal.open ? modal.scrollTop : 0);
      scrollLeft = panel.scrollLeft + (modal.open ? modal.scrollLeft : 0);
    }
    const showing = isVisible();
    // Suspend interaction and narrow-screen dialogs without taking space away
    // from the desktop navigator while Questions overlays the manuscript.
    const occupying = showing || ((suspended || focusHidden) && open && !small?.matches);
    if(small?.matches&&showing){if(drawer.parentElement!==modal)modal.append(drawer);drawer.hidden=false;if(modal.isConnected&&!modal.open&&modal.showModal)modal.showModal();}
    else{if(modal.open&&modal.close)modal.close();if(drawer.parentElement!==element)element.append(drawer);drawer.hidden=!occupying;}
    element.classList.toggle('navigation-closed', !occupying);
    drawer.style.visibility=focusHidden?'hidden':'';toggle.hidden=focusHidden;
    drawer.inert = !showing; drawer.setAttribute('aria-hidden', String(!showing));
    // One short name that never changes width; the state is in its accessible name and its filled face.
    toggle.setAttribute('aria-label', occupying ? 'Close navigation' : 'Navigation');
    toggle.setAttribute('aria-expanded', String(showing));
    toggle.title = `${showing ? 'Close' : 'Open'} navigation (Cmd/Ctrl+\\)`;
    changed(occupying);
    if (showing) {
      panel.scrollTop = scrollTop; panel.scrollLeft = scrollLeft;
      // Depending on the narrow layout, the dialog itself owns the overflow.
      if (modal.open) { modal.scrollTop = scrollTop - panel.scrollTop; modal.scrollLeft = scrollLeft - panel.scrollLeft; }
    }
    wasShowing = showing;
  }
  function save() {
    try { preferenceStorage().setItem(STORAGE_KEY, JSON.stringify({open, v: 2})); } catch { /* Convenience only. */ }
  }
  function setOpen(value: boolean, focus = false) {
    const containedFocus = drawer.contains(document.activeElement);
    narrowSuppressed = false; open = value; chosen = true; render(); save();
    if (focus || containedFocus) {
      (open ? panel : toggle).focus({preventScroll: true});
      // With a book open the button leaves the bar with the drawer, so the keyboard goes back to the words.
      if (!open && document.activeElement !== toggle) returnFocus?.();
    }
  }
  const resize=()=>{
    // A desktop preference must not open a modal over an active writer when
    // the window narrows. Keep navigation available by explicit choice, and
    // retain its desktop preference and any focus already inside the drawer.
    if(small?.matches&&!drawer.contains(document.activeElement))narrowSuppressed=true;
    render();
  };small?.addEventListener?.('change',resize);
  render();queueMicrotask(()=>{if(element.isConnected)render();});
  return {element,
    /** The strip along the bottom now lists the scenes, so the drawer waits until it is asked for. True when it held the keyboard. */
    stepAside() { if (chosen || !open) return false; const held = drawer.contains(document.activeElement); open = false; chosen = true; render(); return held; },
    focus(value:boolean){focusHidden=value;render();}, suspend(value: boolean) {if (suspended && !value && small?.matches) narrowSuppressed = true; suspended = value; render();}, close:()=>setOpen(false), destroy:()=>{small?.removeEventListener?.('change',resize);if(modal.open&&modal.close)modal.close();modal.remove();}, select: (focus = true) => setOpen(true, focus), toggle: () => setOpen(!isVisible(), true), visible: isVisible};
}
