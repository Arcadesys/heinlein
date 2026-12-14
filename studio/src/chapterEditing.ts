import {StateEffect,StateField,EditorState,type Extension,type Transaction} from '@codemirror/state';
import {EditorView} from '@codemirror/view';
import {invertedEffects} from '@codemirror/commands';
import {assembleChapter,type AssembledChapter} from './assembledChapter';
import {applyRawChanges} from './editor';
import type {Document,LocalCore,RecoveryDraft} from './localCore';
export interface ChapterChange {from:number;to:number;insert:string}
export function editChapter(before:AssembledChapter,changes:ChapterChange[]):AssembledChapter {
  const perScene=new Map<string,ChapterChange[]>();
  for(const change of changes){
    const part=before.parts.find(p=>change.from>=p.from&&change.to<=p.to);
    if(!part)throw Error('The --- breaks separate source scenes. Edit within a scene; use Library actions to change scene structure.');
    const list=perScene.get(part.document.path)??[];
    list.push({from:part.bodyFrom+change.from-part.from,to:part.bodyFrom+change.to-part.from,insert:change.insert});perScene.set(part.document.path,list);
  }
  return assembleChapter(before.chapter,before.parts.map(part=>({...part.document,text:perScene.has(part.document.path)?applyRawChanges(part.document.text,perScene.get(part.document.path)!):part.document.text})));
}
export function chapterEditExtension(initial:AssembledChapter,changed:(chapter:AssembledChapter)=>void,notice:(message:string)=>void):Extension {
  const restore=StateEffect.define<AssembledChapter>();
  const edits=(tr:Transaction)=>{const changes:ChapterChange[]=[];tr.changes.iterChanges((from,to,_a,_b,insert)=>changes.push({from,to,insert:insert.toString()}));return changes;};
  const field=StateField.define<AssembledChapter>({create:()=>initial,update:(before,tr)=>{
    const snapshot=tr.effects.find(e=>e.is(restore));
    if(snapshot?.is(restore)&&snapshot.value.text===tr.newDoc.toString())return snapshot.value;
    return tr.docChanged?editChapter(before,edits(tr)):before;
  }});
  return [field,EditorState.transactionFilter.of(tr=>{
    if(!tr.docChanged)return tr;
    const snapshot=tr.effects.find(e=>e.is(restore));if(snapshot?.is(restore)&&snapshot.value.text===tr.newDoc.toString())return tr;
    try{const after=editChapter(tr.startState.field(field),edits(tr));if(after.text!==tr.newDoc.toString())throw Error('This edit changes a protected scene boundary.');return tr;}
    catch(error){queueMicrotask(()=>notice(error instanceof Error?error.message:String(error)));return [];}
  }),invertedEffects.of(tr=>tr.docChanged?[restore.of(tr.startState.field(field))]:[]),EditorView.updateListener.of(update=>{if(update.docChanged)changed(update.state.field(field));})];
}
/** Stage every changed scene before writing any of the chapter's source files. */
export function createChapterWriter(core: LocalCore, repositoryId: string, initial: AssembledChapter, onSaved?: (document: Document) => void) {
  const baseline = new Map(initial.parts.map(part => [part.document.path, part.document]));
  const drafts = new Map<string, RecoveryDraft>();
  let current = initial;
  let queue = Promise.resolve();

  function run<T>(work: () => Promise<T>) {
    const result = queue.then(work);
    queue = result.then(() => {}, () => {});
    return result;
  }

  function pending() {
    return current.parts.filter(({document}) => document.text !== baseline.get(document.path)?.text);
  }

  async function discard(path: string) {
    const draft = drafts.get(path);
    if (!draft) return;
    await core.discardRecovery(repositoryId, path, draft.id);
    drafts.delete(path);
  }

  async function stage() {
    // Typing may change any scene during the first await. Keep one snapshot
    // for recovery, disk checks and writes, including the set of changed paths.
    const snapshots = pending().map(part => ({...part.document}));
    const paths = new Set(snapshots.map(doc => doc.path));
    for (const doc of snapshots) {
      const base = baseline.get(doc.path)!;
      drafts.set(doc.path, await core.stageRecovery(repositoryId, doc.path, base.contentHash, doc.text));
    }
    for (const path of drafts.keys()) if (!paths.has(path)) await discard(path);
    return snapshots;
  }

  async function save() {
    const snapshots = await stage();
    for (const doc of snapshots) {
      const disk = await core.readDocument(repositoryId, doc.path);
      if (disk.contentHash !== baseline.get(doc.path)!.contentHash)
        throw Error(`The source scene changed on disk: ${doc.path}. The chapter buffer and recovery drafts are retained.`);
    }
    for (const doc of snapshots) {
      const saved = await core.saveDocument(repositoryId, doc.path, baseline.get(doc.path)!.contentHash, doc.text);
      baseline.set(doc.path, saved);
      onSaved?.(saved);
      await discard(doc.path);
    }
    // Edits made during this save need recovery against the new disk hashes.
    await stage();
    return pending().length === 0;
  }

  return {
    changed(value: AssembledChapter) { current = value; },
    view() {
      return assembleChapter(current.chapter, current.parts.map(({document}) => ({
        ...document, contentHash: baseline.get(document.path)!.contentHash,
      })));
    },
    dirty: () => pending().length > 0,
    stage: () => run(async () => { await stage(); }),
    save: () => run(save),
    discard: () => run(async () => { for (const path of drafts.keys()) await discard(path); }),
  };
}
