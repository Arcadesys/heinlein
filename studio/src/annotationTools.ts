import {formatKeys} from './shortcuts';

/**
 * The three editorial tools: Pencil edits the words, Sticky leaves a note, and
 * X asks for words to be removed without removing them. They need no AI account
 * and show wherever a scene or chapter can be edited.
 */
export type AnnotationToolId = 'pencil' | 'sticky' | 'x';
export interface AnnotationTool {id: AnnotationToolId; label: string; keys: string; description: string}
export const ANNOTATION_TOOLS: readonly AnnotationTool[] = [
  {id: 'pencil', label: 'Pencil', keys: '⌘⌥P', description: 'Change the words yourself.'},
  {id: 'sticky', label: 'Sticky', keys: '⌘⌥M', description: 'Leave a note. Never exported.'},
  {id: 'x', label: 'X out', keys: '⌘⌥X', description: 'Ask to remove. Nothing is deleted.'},
];

/** Heinlein's own actions in the box beside highlighted text. */
export type HintIconId = AnnotationToolId | 'ask' | 'revise' | 'fix';
const SHAPES: Record<HintIconId, string[]> = {
  pencil: ['M4 20l1.2-4.8L16.4 4a2 2 0 0 1 2.8 0l.8.8a2 2 0 0 1 0 2.8L8.8 18.8z', 'M14 6.4l3.6 3.6'],
  sticky: ['M4 4h16v10l-6 6H4z', 'M20 14h-6v6', 'M8 9h8'],
  x: ['M5 5l14 14', 'M19 5L5 19'],
  ask: ['M4 4h16v12H9l-5 4z'],
  revise: ['M4 9h13l-4-4', 'M20 15H7l4 4'],
  fix: ['M4 12l5 5L20 6'],
};
/** A decorative line icon. The button's text always names the tool too. */
export function toolIcon(id: HintIconId): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('aria-hidden', 'true'); svg.setAttribute('focusable', 'false');
  svg.setAttribute('class', `annotation-icon annotation-icon-${id}`);
  for (const d of SHAPES[id]) { const path = document.createElementNS(ns, 'path'); path.setAttribute('d', d); svg.append(path); }
  return svg;
}

/** The always-visible tool group beside Source / Reading. Pressing one keeps the editor's focus and highlight. */
export function createAnnotationTools(run: Record<AnnotationToolId, () => void>): HTMLElement {
  const group = document.createElement('div'); group.className = 'annotation-tools';
  group.setAttribute('role', 'group'); group.setAttribute('aria-label', 'Editing marks');
  for (const tool of ANNOTATION_TOOLS) {
    const node = document.createElement('button'); node.type = 'button'; node.dataset.tool = tool.id;
    node.append(toolIcon(tool.id), tool.label);
    node.title = `${tool.label}: ${tool.description} (${formatKeys(tool.keys)})`;
    node.addEventListener('mousedown', event => event.preventDefault());
    node.addEventListener('click', run[tool.id]);
    group.append(node);
  }
  return group;
}
