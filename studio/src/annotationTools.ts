/**
 * The two marks for highlighted words: Sticky leaves a note, and X asks for words
 * to be removed without removing them. They need no AI account. They appear beside
 * a highlight and nowhere else, because without one there is nothing to mark.
 */
export type AnnotationToolId = 'sticky' | 'x';
export interface AnnotationTool {id: AnnotationToolId; label: string; keys: string; description: string}
export const ANNOTATION_TOOLS: readonly AnnotationTool[] = [
  {id: 'sticky', label: 'Sticky', keys: '⌘⌥M', description: 'Leave a note. Never exported.'},
  {id: 'x', label: 'X out', keys: '⌘⌥X', description: 'Ask to remove. Nothing is deleted.'},
];

/** Heinlein's own actions in the box beside highlighted text. */
export type HintIconId = AnnotationToolId | 'ask' | 'revise' | 'fix';
const SHAPES: Record<HintIconId, string[]> = {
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
