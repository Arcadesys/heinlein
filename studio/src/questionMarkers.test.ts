// @vitest-environment jsdom
import {afterEach, describe, expect, it} from 'vitest';
import {createEditor} from './editor';
let editor: ReturnType<typeof createEditor>;
afterEach(()=>{editor?.destroy();document.body.replaceChildren();});
describe('question passage decorations',()=>{
  it('converts raw CRLF anchors without changing source and clears markers on edits',()=>{
    const host=document.createElement('div');document.body.append(host);const source='Before\r\nRain — 🐺.\r\nAfter';editor=createEditor(host,source,()=>{},()=>{});
    const from=source.indexOf('Rain'),to=source.indexOf('\r\nAfter');
    editor.setPassages([{id:'one',from,to,label:'1 suggestion',active:true,open:()=>{}}]);editor.selectPassage(from,to);
    expect(editor.view.state.sliceDoc(editor.view.state.selection.main.from,editor.view.state.selection.main.to)).toBe('Rain — 🐺.');expect(editor.text()).toBe(source);
    // A waiting change shows its own card and the Heinlein button leads to it, so the margin carries no star.
    expect(host.querySelector('.question-passage-chips')).not.toBeNull();expect(host.querySelector('.question-passage-chip')).toBeNull();
    editor.view.dispatch({changes:{from:0,insert:'x'}});expect(host.querySelector('.question-passage-chip')).toBeNull();
  });
  it('keeps one quiet marker per line for adjacent anchors, with no unlabelled button',()=>{
    const host=document.createElement('div');document.body.append(host);editor=createEditor(host,'one\ntwo\nthree',()=>{},()=>{});
    editor.setPassages([{id:'one',from:0,to:3,label:'Answer ready',active:false,open:()=>{}},{id:'two',from:4,to:7,label:'1 suggestion',active:false,open:()=>{}}]);
    expect(host.querySelectorAll('.question-passage-chips button')).toHaveLength(0);
  });
});
