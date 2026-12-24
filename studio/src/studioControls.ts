export function el<K extends keyof HTMLElementTagNameMap>(tag: K, text = '', className = ''): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.textContent = text;
  node.className = className;
  return node;
}
export function button(label: string, action: () => void, className = '') {
  const node = el('button', label, className);
  node.type = 'button';
  node.addEventListener('click', action);
  return node;
}
/** Set text only when it differs. Replacing a text node with the same words still makes the browser restyle around it. */
export function setText(node: HTMLElement, text: string) {
  if (node.textContent !== text) node.textContent = text;
}
/** Put `node` just before `next`, unless it is already there. */
export function placeBefore(parent: HTMLElement, node: Node, next: Node) {
  if (node.parentNode !== parent || node.nextSibling !== next) parent.insertBefore(node, next);
}
/** Bring a list row into view after the frame settles. Only its panel scrolls, and only when the row is out of sight. */
export function revealInPanel(find: () => HTMLElement | null) {
  requestAnimationFrame(() => {
    const row = find(), panel = row?.closest<HTMLElement>('.panel');
    if (!row || !panel) return;
    const at = row.getBoundingClientRect(), box = panel.getBoundingClientRect();
    // The New scene and New chapter buttons stay over the end of the list.
    const footer = panel.querySelector('.tree-footer')?.getBoundingClientRect();
    const bottom = footer?.height ? Math.min(box.bottom, footer.top) : box.bottom;
    if (!at.height || (at.top >= box.top && at.bottom <= bottom)) return;
    panel.scrollTop += at.top - box.top - (bottom - box.top - at.height) / 2;
  });
}
