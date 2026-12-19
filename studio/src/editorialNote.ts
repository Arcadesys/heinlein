import type {ReviewEdit, ReviewSnapshot} from './localCore';
import './editorialNote.css';

export type NoteAction = 'accept' | 'direction' | 'chat';
export interface NoteRequest {
  action: NoteAction;
  note: string;
  direction?: string;
}

// Only an exact, unique quote from the captured source can stand in for a linked diff.
// The page bridge still checks the saved hash, accepted lineage and current editor.
export function evidenceTarget(sources: ReviewSnapshot[], path: string, quote: string, note: string): ReviewEdit | undefined {
  if (!quote.trim()) return;
  const matches = sources.filter(s => (s.path === path || path === 'Selected review scope') && s.source.includes(quote));
  if (matches.length !== 1) return;
  const s = matches[0], offset = s.source.indexOf(quote);
  if (s.source.lastIndexOf(quote) !== offset) return;
  const bytes = new TextEncoder(), fromUtf8 = bytes.encode(s.source.slice(0, offset)).length;
  return {path:s.path, original:quote, replacement:'', reason:note, id:crypto.randomUUID(),
    fromUtf8, toUtf8:fromUtf8 + bytes.encode(quote).length, role:'editor', status:'pending', proposalId:null};
}

export function notePrompt({action, note, direction}: NoteRequest) {
  const task = action === 'chat' ? 'Discuss this note with me. What does the passage gain or lose if we change it?'
    : 'Propose a focused revision of the selected passage. Preserve the writer’s voice and established facts.';
  return ['Editorial note — ' + note, task,
    direction ? 'My solution takes priority.\n' + direction : ''].filter(Boolean).join('\n\n');
}

export function noteControls(note:string, run:(request:NoteRequest)=>Promise<void>, hasTarget:boolean) {
  const group = document.createElement('div');
  group.className = 'editorial-note-actions';
  group.setAttribute('role','group');
  group.setAttribute('aria-label','Respond to editorial note');
  const hint = document.createElement('p');
  hint.textContent = hasTarget
    ? 'Accept note sends the note and passage to your selected model for a proposed fix. You approve the wording separately.'
    : 'Highlight the passage in the reviewed source first. Accept note requests a proposed fix from your selected model.';
  const form = document.createElement('div');
  form.hidden = true;
  const label = document.createElement('label');
  label.textContent = 'Your solution or instructions';
  const input = document.createElement('textarea');
  input.rows = 4;
  label.append(input);
  const message = document.createElement('p');
  message.setAttribute('role','status');
  function button(title:string, click:()=>void) {
    const el = document.createElement('button');
    el.type='button'; el.textContent=title; el.onclick=click;
    return el;
  }
  let busy=false;
  async function start(action:NoteAction) {
    if (busy) return;
    if (action==='direction' && !input.value.trim()) {
      message.textContent='Write your solution first.'; input.focus(); return;
    }
    busy=true;
    group.setAttribute('aria-busy','true');
    message.textContent='Checking the passage…';
    try {
      await run({action,note,direction:action==='direction'?input.value.trim():undefined});
      message.textContent=action==='chat'?'Discussion opened.':'Check the proposal in Revise.';
    } catch(error) {
      message.textContent=error instanceof Error ? error.message : 'Could not open this note. Refresh the review.';
    } finally {
      busy=false; group.removeAttribute('aria-busy');
    }
  }
  const direct=button('Give direction',()=>{
    form.hidden=!form.hidden;
    direct.setAttribute('aria-expanded',String(!form.hidden));
    if (!form.hidden) input.focus();
  });
  direct.setAttribute('aria-expanded','false');
  form.append(label,button('Generate with my direction',()=>void start('direction')));
  group.append(hint,button('Accept note',()=>void start('accept')),direct,
    button('Chat about it',()=>void start('chat')),form,message);
  return group;
}
