// @vitest-environment jsdom
import {describe, expect, it} from 'vitest';
import {listedChords, shortcutSheet} from './shortcuts';

// Indirect import keeps production TypeScript independent of Node type packages.
const fsModule = 'node:fs';
const {readFileSync} = await import(fsModule) as {readFileSync(path: string, encoding: 'utf8'): string};
const processModule = 'node:process';
const {cwd} = await import(processModule) as {cwd(): string};

describe('shortcut sheet', () => {
  it('lists every shortcut the app shows in buttons and the palette', () => {
    const source = readFileSync(`${cwd()}/src/studio.ts`, 'utf8');
    const shown = [...source.matchAll(/formatKeys\('([^']+)'\)/g)].flatMap(match => match[1].replace(/\\\\/g, '\\').split(/\s+/));
    const listed = listedChords();
    expect(shown.length).toBeGreaterThan(10);
    expect(shown.filter(chord => !listed.has(chord))).toEqual([]);
  });
  it('filters rows as the writer types', () => {
    const sheet = shortcutSheet(); document.body.append(sheet);
    const search = sheet.querySelector<HTMLInputElement>('input[type="search"]')!;
    search.value = 'note'; search.dispatchEvent(new Event('input'));
    const visible = [...sheet.querySelectorAll<HTMLElement>('.shortcut-row')].filter(row => !row.hidden).map(row => row.querySelector('dt')!.textContent);
    expect(visible).toEqual(['Pencil: edit the words', 'Sticky: add a note', 'X out: ask to remove words', 'Next note', 'Previous note', 'Fix my notes']);
    search.value = 'zzz'; search.dispatchEvent(new Event('input'));
    expect(sheet.querySelector<HTMLElement>('.shortcut-none')!.hidden).toBe(false);
  });
});
