import type {Document, DraftingState, Manuscript} from './localCore';
import type {AssembledChapter} from './assembledChapter';
import {el} from './studioControls';

export function createWriterPage(
  doc: Document,
  assembled: AssembledChapter | null,
  state: DraftingState | null,
  currentBook: Manuscript | null,
  editable: boolean,
) {
  const sceneInfo = state?.scenes.find((scene) => scene.path === doc.path);
  const regularScenes = state?.scenes.filter((scene) => !scene.reference) ?? [];
  const sceneIndex = sceneInfo ? regularScenes.indexOf(sceneInfo) : -1;
  const sourceKind =
    sceneInfo ||
    currentBook?.volumes.some((volume) =>
      volume.chapters.some((chapter) => chapter.scenes.some((scene) => scene.path === doc.path)),
    )
      ? 'Source scene'
      : 'Source file';
  const title = el(
    'h2',
    assembled?.chapter.title ||
      sceneInfo?.title ||
      (doc.path.split('/').pop() || doc.path).replace(/\.(?:md|markdown)$/i, ''),
    'page-title',
  );
  title.tabIndex = -1;
  const source = el(
    'p',
    assembled ? `${assembled.chapter.title} · ${assembled.parts.length} scenes` : doc.path,
    'path',
  );
  const documentRole = el(
    'span',
    assembled
      ? 'Editing chapter'
      : doc.generatedCompatibility
        ? 'Reading assembled source'
        : editable
          ? 'Editing'
          : 'Reading source',
    'document-role',
  );
  const badge = el(
    'p',
    assembled
      ? 'Chapter manuscript · Editable source scenes'
      : doc.generatedCompatibility
        ? 'Assembled chapter · Revise its source scenes'
        : 'Source file · Read-only',
    'badge',
  );
  if (!doc.generatedCompatibility && editable)
    badge.textContent = /\.txt$/i.test(doc.path) ? 'Source file · Editable text' : `${sourceKind} · Editable Markdown`;
  const metadata = el('details', '', 'metadata');
  metadata.append(
    el('summary', 'Document details'),
    source,
    el('p', `${doc.sizeBytes.toLocaleString()} bytes · Raw UTF-8 source`),
    el('pre', doc.frontmatter ?? 'No frontmatter', 'frontmatter'),
  );
  const text = el('pre', doc.text, 'source-text');
  text.tabIndex = 0;
  text.setAttribute('aria-label', 'Read-only raw source');
  // Never interpret manuscript HTML, scripts, links, or embedded instructions.
  const meta = el('div', '', 'page-meta');
  meta.append(documentRole, source, badge);
  const page = el('div', '', 'page');
  page.append(
    el(
      'p',
      assembled
        ? 'Assembled chapter'
        : sceneInfo?.reference
          ? 'Reference sheet'
          : sceneIndex >= 0
            ? `Scene ${sceneIndex + 1} of ${regularScenes.length}`
            : sourceKind,
      'eyebrow',
    ),
    title,
    meta,
    metadata,
    text,
  );
  return {page, title, text, metadata, documentRole};
}
