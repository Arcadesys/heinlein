// @vitest-environment jsdom
import {expect,it,vi} from 'vitest';
import {makeAnchor} from './anchor';
import {emptyQueue,addItems} from './model';
import {createEditQueuePanel} from './panel';

for (const kind of ['swarm','claude'] as const) {
  for(const replacement of [null, 'Rain fell.']) {
    it(kind+' routes '+(replacement?'edits':'questions')+' without deciding or applying',async()=>{
      let source='Then it rained.';
      const state=emptyQueue(), respond=vi.fn(async()=>{}), apply=vi.fn(), save=vi.fn();
      addItems(state,[{file:'ms/a.md',chapter:'One',source:{kind,label:'Reader'},reason:'Too abrupt?',replacement,
        anchor:makeAnchor(source,5,source.length)}]);
      const panel=createEditQueuePanel({state,respond,apply,save,textOf:()=>source});
      const group=panel.element.querySelector('.editorial-note-actions')!;
      const button=(name:string)=>[...group.querySelectorAll('button')].find(b=>b.textContent===name)!;
      button('Give direction').click();
      const input=group.querySelector('textarea')!;
      input.value='Stay with the rain.';
      panel.refresh();
      expect(panel.element.contains(input)).toBe(true);
      button('Generate with my direction').click();
      expect(respond).toHaveBeenCalledWith(expect.objectContaining({direction:input.value,action:'direction'}),'ms/a.md',5,source.length);
      await Promise.resolve();
      source='Another day.';
      panel.refresh();
      expect(panel.element.querySelector('.editorial-note-actions')).toBeNull();
      expect(apply).not.toHaveBeenCalled();expect(save).not.toHaveBeenCalled();
      expect(state.items[0].decision).toBe('pending');
    });
  }
}
