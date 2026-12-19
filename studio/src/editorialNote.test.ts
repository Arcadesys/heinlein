import {expect, it} from 'vitest';
import {evidenceTarget} from './editorialNote';
import {readPacket} from './reviewPacket';

it('uses UTF-8 offsets only with unique, exact evidence',()=>{
  const a={path:'a.md',source:'🦊 fox and fox. Rain!',sourceHash:'a'};
  expect(evidenceTarget([a],a.path,'Rain!','sound')).toMatchObject({fromUtf8:18,toUtf8:23});
  expect(evidenceTarget([a],a.path,'fox','ambiguous')).toBeUndefined();
  expect(evidenceTarget([a],a.path,'rain','different')).toBeUndefined();
  expect(evidenceTarget([a,{...a,path:'b.md'}],'Selected review scope','Rain!','ambiguous')).toBeUndefined();
});
it('rejects unsafe paths, missing quotes and malformed packet fields',()=>{
  const entry={kind:'Question',chapter:'One',note:'Where?',passage:'The station.',path:'ms/a.md',sourceHash:'b'.repeat(64)};
  const read=(changes:Partial<typeof entry>)=>readPacket(JSON.stringify({title:'Train',format:'heinlein-review-1',notes:[{...entry,...changes}]}));
  expect(read({}).notes).toEqual([entry]);
  for(const change of [{path:'../a.md'},{path:'/a.md'},{path:'secret.txt'},{sourceHash:'old'},{passage:''}])expect(()=>read(change)).toThrow();
});
