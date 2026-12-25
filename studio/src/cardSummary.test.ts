import {expect, it} from 'vitest';
import {readSummary, withSummary} from './cardSummary';
import {exportBody} from './markdownExport';

const prose = 'The ferry came in late.\n\n---\n\nMarlo — counted twice.\n';
it('adds, changes and removes a summary without touching the prose', () => {
  const added = withSummary(prose, 'Marlo: finds "one" crate short\nand says nothing');
  expect(readSummary(added)).toBe('Marlo: finds "one" crate short\nand says nothing');
  expect(added.endsWith(prose)).toBe(true); expect(exportBody(added)).toBe(prose);
  const changed = withSummary(added, 'Shorter'); expect(readSummary(changed)).toBe('Shorter'); expect(changed.endsWith(prose)).toBe(true);
  expect(withSummary(changed, '  ')).toBe(prose); expect(withSummary(prose, '')).toBe(prose);
});
it('keeps other details, comments and their order exactly', () => {
  const source = `---\ntitle: The Ferry # working title\nsynopsis: >\n  Old words\n  on two lines\ntags: [sea, night]\n---\n${prose}`;
  expect(readSummary(source)).toBe('Old words on two lines');
  expect(withSummary(source, 'New')).toBe(`---\ntitle: The Ferry # working title\nsynopsis: "New"\ntags: [sea, night]\n---\n${prose}`);
  expect(withSummary(source, '')).toBe(`---\ntitle: The Ferry # working title\ntags: [sea, night]\n---\n${prose}`);
  expect(withSummary(`---\ntitle: A\n---\n${prose}`, 'New')).toBe(`---\ntitle: A\nsynopsis: "New"\n---\n${prose}`);
  expect(withSummary(`---\nsynopsis:\ntitle: A\n---\n${prose}`, 'New')).toBe(`---\nsynopsis: "New"\ntitle: A\n---\n${prose}`);
});
it('keeps Windows line endings and a byte order mark', () => {
  const source = '\uFEFF---\r\ntitle: A\r\n---\r\nRain.\r\n';
  expect(withSummary(source, 'Wet')).toBe('\uFEFF---\r\ntitle: A\r\nsynopsis: "Wet"\r\n---\r\nRain.\r\n');
  expect(withSummary('Rain.\r\nMore.', 'Wet')).toBe('---\r\nsynopsis: "Wet"\r\n---\r\nRain.\r\nMore.');
});
it('refuses details it cannot read or change safely', () => {
  for (const source of ['---\ntitle: open', '---\ntitle: [broken\n---\nRain.', '---\n{title: A}\n---\nRain.']) expect(() => withSummary(source, 'New')).toThrow('was not saved');
});
