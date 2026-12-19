import {noteControls, type NoteRequest} from './editorialNote';

export interface PacketNote {
  kind: 'Question' | 'Edit';
  chapter: string;
  path: string;
  sourceHash: string;
  passage: string;
  note: string;
  proposal?: string;
}
type Packet = {title:string; notes:PacketNote[]};

export function readPacket(text:string):Packet {
  const data=JSON.parse(text);
  const valid=(s:unknown,max:number)=>typeof s==='string' && s.trim() && s.length<=max;
  if (data?.format!=='heinlein-review-1' || !valid(data.title,150) || !Array.isArray(data.notes) ||
      !data.notes.length || data.notes.length>500 || !data.notes.every((n:PacketNote)=>
        n && ['Question','Edit'].includes(n.kind) && valid(n.chapter,200) && valid(n.path,1024) &&
        !n.path.split('/').some(s=>!s||s.startsWith('.')) && !/[\\:\x00-\x1f]/.test(n.path) &&
        /\.md$/i.test(n.path) && typeof n.sourceHash==='string' && /^[a-f0-9]{64}$/.test(n.sourceHash) &&
        valid(n.passage,12000) && valid(n.note,3000) && (n.proposal===undefined || valid(n.proposal,4000)))) {
    throw new Error('Choose a Heinlein review notes file.');
  }
  return data;
}

/** Imported notes are a local reading aid. Never register them as native reviewer decisions. */
export function reviewPacket(project:()=>string|undefined, respond:(n:PacketNote,r:NoteRequest,session:string)=>Promise<void>) {
  const root=document.createElement('details');
  root.className='review-packet';
  const summary=document.createElement('summary');
  summary.textContent='Open review notes';
  const label=document.createElement('label');
  label.textContent='Choose a Heinlein review JSON file';
  const file=document.createElement('input');
  file.type='file'; file.accept='.json,application/json';
  label.append(file);
  const status=document.createElement('p'); status.setAttribute('role','status');
  const content=document.createElement('div');
  root.append(summary,label,status,content);
  let owner:string|undefined, generation=0;
  function reset(){
    generation++; owner=undefined; root.open=false;
    content.replaceChildren(); file.value=''; status.textContent=''; summary.textContent='Open review notes';
  }
  file.onchange=async()=>{
    const picked=file.files?.[0], session=project();
    if (!picked || !session) return;
    const epoch=++generation; owner=session; content.replaceChildren(); file.value='';
    summary.textContent='Open review notes';
    try{
      if(picked.size>3000000)throw new Error();
      const packet=readPacket(await picked.text());
      if(epoch!==generation||project()!==session)return;
      summary.textContent=packet.title+' · Review notes';
      status.textContent='Local preview. Choose a note to work on.';
      const select=document.createElement('select');
      select.setAttribute('aria-label','Review note');
      const area=document.createElement('section');
      packet.notes.forEach((n,i)=>select.add(new Option((i+1)+' · '+n.kind+' · '+n.chapter,i.toString())));
      function show(){
        const i=select.selectedIndex, n=packet.notes[i];
        const heading=document.createElement('h3');
        heading.textContent=n.kind+' '+(i+1)+' of '+packet.notes.length+' · '+n.chapter;
        const note=document.createElement('p'); note.textContent=n.note;
        const passage=document.createElement('blockquote'); passage.textContent=n.passage;
        area.replaceChildren(heading,note,passage);
        if(n.proposal){
          const proposal=document.createElement('p');
          proposal.textContent='Proposed wording — '+n.proposal;
          area.append(proposal);
        }
        const instructions=n.proposal?n.note+'\nProposed wording — '+n.proposal:n.note;
        area.append(noteControls(instructions,async r=>{
          if(!session||epoch!==generation||project()!==session)throw new Error('Reopen the notes in the original project.');
          await respond(n,r,session);
        },true));
      }
      select.onchange=show;
      content.append(select,area); show(); select.focus();
    }catch{if(epoch===generation) status.textContent='Choose a valid Heinlein review JSON file under 3 MB.';}
  };
  return {root, refresh(){if(owner && owner!==project())reset();},reset};
}
