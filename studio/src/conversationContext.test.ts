// @vitest-environment jsdom
import {expect, it, vi} from 'vitest';
import {createConversationContext} from './conversationContext';
import {assembleChapter} from './assembledChapter';
import type {ThreadScope} from './threadStore';
import type {Document} from './localCore';

const doc = (path: string, text = path): Document => ({
  path,
  text,
  contentHash: 'hash-' + path,
  sizeBytes: text.length,
  generatedCompatibility: false,
  frontmatter: null,
});
const scope = (id: string): ThreadScope => ({
  kind: 'chapter',
  id,
  path: id,
  label: id,
  scenePaths: [id + '-1.md', id + '-2.md'],
});
function setup() {
  const chapter = assembleChapter({title: 'First', number: 1, source: 'first', path: '', scenes: [{path: 'a.md'}]}, [
    doc('a.md', 'Only the first chapter'),
  ]);
  const host = {
    standalone: null,
    editor: null,
    opened: doc('first'),
    currentChapter: chapter,
    repository: {id: 'book', name: 'Book', manifests: []},
    disposed: false,
    selecting: false,
    structuralBusy: false,
    repositoryDetached: false,
    status: document.createElement('p'),
    edits: 0,
  };
  const readDocument = vi.fn(async (_id: string, path: string) => doc(path));
  const present = vi.fn(() => true);
  const context = createConversationContext(
    {readDocument},
    host,
    {documentEpoch: 1, recoveryPending: false},
    {
      drafting: () => null,
      reading: () => false,
      chapterText: () => chapter.text,
      fromReference: () => false,
      asking: () => false,
      prepareDraft: async () => false,
      showDocument: async () => false,
      present,
      review: async () => false,
    },
  );
  return {context, readDocument, present, host};
}
it('opens a different chapter without substituting the mounted chapter or losing the original source', async () => {
  const {context, readDocument} = setup();
  expect(await context.openWriterThread(undefined, scope('second'))).toBe(true);
  expect(context.current()).toMatchObject({path: 'second', source: 'second-1.md\n\nsecond-2.md'});
  expect(readDocument).toHaveBeenCalledTimes(2);
  context.reset();
  expect(context.current()?.source).toBe('Only the first chapter');
});
it('keeps the prior scope and draft context when a panel refuses a switch', async () => {
  const {context, present} = setup();
  await context.openWriterThread(undefined, scope('second'));
  const before = context.current();
  present.mockReturnValue(false);
  expect(await context.openWriterThread(undefined, scope('third'))).toBe(false);
  expect(context.currentThreadScope()?.id).toBe('second');
  expect(context.current()).toEqual(before);
});
it.each(['superseded', 'edited'])('stops a %s chapter read without opening a stale chat', async (reason) => {
  const {context, readDocument, present, host} = setup();
  let release!: (doc: Document) => void;
  readDocument.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        release = resolve;
      }),
  );
  const pending = context.openWriterThread(undefined, scope('second'));
  if (reason === 'edited') host.edits++;
  else await context.openWriterThread(undefined, scope('third'));
  release(doc('second-1.md'));
  expect(await pending).toBe(false);
  expect(readDocument).not.toHaveBeenCalledWith('book', 'second-2.md');
  expect(present).toHaveBeenCalledTimes(reason === 'edited' ? 0 : 1);
  expect(context.currentThreadScope()?.id).toBe(reason === 'edited' ? 'first' : 'third');
});
it('refuses a mismatched source without changing scope', async () => {
  const {context, readDocument, present} = setup();
  readDocument.mockResolvedValueOnce(doc('unrelated.md'));
  await expect(context.openWriterThread(undefined, scope('second'))).rejects.toThrow('Nothing was sent');
  expect(context.currentThreadScope()?.id).toBe('first');
  expect(present).not.toHaveBeenCalled();
});
