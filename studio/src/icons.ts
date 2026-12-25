import './icons.css';

/** The shapes are drawn in icons.css, one rule for each name. */
export const ICONS = ['navigation', 'reading', 'source', 'heinlein', 'more', 'find', 'split', 'beside', 'counts', 'goal', 'page', 'branch', 'full-screen', 'appearance', 'shortcuts', 'download', 'save', 'undo', 'redo', 'details', 'image', 'history', 'add', 'folder', 'book', 'list', 'decide', 'guide', 'back', 'connect', 'expand', 'collapse', 'corkboard', 'shelf', 'close'] as const;
export type IconName = typeof ICONS[number];
/** Put an icon before a control's words. It is drawn by CSS, so later text changes leave it in place. */
export function withIcon<T extends HTMLElement>(node: T, name: IconName): T {
  if (node.dataset.icon !== name) node.dataset.icon = name;
  return node;
}
