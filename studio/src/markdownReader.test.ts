// @vitest-environment jsdom
import {beforeEach, describe, expect, it, vi} from 'vitest';
import {frontmatterEnd} from './assembledChapter';
import {createMarkdownReader, linkIsUnsafe, READING_LIMIT_BYTES, renderMarkdown} from './markdownReader';
import type {ReviewMark} from './reviewMarks';

const whole = (text: string) => [{from: 0, to: text.length}];
const render = (text: string, marks: ReviewMark[] = []) => renderMarkdown(text, whole(text), marks);
const mark = (id: string, from: number, to: number, kind: ReviewMark['kind'] = 'replace', group: string | null = null): ReviewMark => ({id, from, to, kind, group});
const at = (text: string, part: string): [number, number] => [text.indexOf(part), text.indexOf(part) + part.length];
beforeEach(() => document.body.replaceChildren());

describe('Markdown reading renderer', () => {
  it('formats headings, emphasis, lists, quotes, code, rules and tables below the page heading', () => {
    const {content} = render('# One\n\n## Two\n\nA *soft* **strong** ~~gone~~ `code` line.\n\n- a\n- b\n\n3. c\n\n> quote\n\n---\n\n```js\nlet x;\n```\n\n| h |\n|---|\n| d |\n');
    expect([...content.querySelectorAll('h3,h4')].map(n => n.tagName)).toEqual(['H3', 'H4']);
    expect(content.querySelector('em')!.textContent).toBe('soft');
    expect(content.querySelector('strong')!.textContent).toBe('strong');
    expect(content.querySelector('s')!.textContent).toBe('gone');
    expect(content.querySelector('p code')!.textContent).toBe('code');
    expect(content.querySelectorAll('ul li')).toHaveLength(2);
    expect(content.querySelector('ol')!.start).toBe(3);
    expect(content.querySelector('blockquote p')!.textContent).toBe('quote');
    expect(content.querySelector('hr')).toBeTruthy();
    expect(content.querySelector('pre.md-code code')!.textContent).toContain('let x;');
    expect(content.querySelector('th')!.textContent).toBe('h');
    expect(content.querySelector('td')!.textContent).toBe('d');
    expect(content.textContent).not.toContain('**');
  });
  it('builds only allowlisted elements with no source-derived attributes', () => {
    const hostile = '<script>alert(1)</script>\n\n<img src=x onerror=alert(1)>\n\nText <b onclick="x()" style="color:red">raw</b> <iframe src="http://evil.test"></iframe>\n\n[a](javascript:alert(1) "t") ![i](http://evil.test/x.png "t") <https://auto.test> [r][ref]\n\n[ref]: http://evil.test/ref\n\n```html\n<script>code()</script>\n```\n\n| <img src=x> |\n|---|\n| <svg onload=x> |\n';
    const {content} = render(hostile);
    document.body.append(content);
    expect(content.querySelector('script,img,iframe,a,svg,object,embed,link,style,video,audio,source,form,input,base,meta')).toBeNull();
    const allowed = new Set(['class', 'tabindex']);
    for (const node of content.querySelectorAll('*')) for (const attribute of node.attributes) expect(allowed.has(attribute.name), `${node.tagName} ${attribute.name}`).toBe(true);
    expect(content.textContent).toContain('<script>alert(1)</script>');
    expect(content.textContent).toContain('<b onclick="x()" style="color:red">');
    expect(content.textContent).toContain('<script>code()</script>');
  });
  it('shows link destinations as text, labels unsafe ones and never loads an image', () => {
    const {content} = render('[safe](https://x.test) [bad](javascript:alert(1)) [odd](java\tscript:x) ![alt](https://x.test/i.png)');
    expect(content.querySelector('a,img')).toBeNull();
    expect(content.querySelector('.md-link')!.textContent).toBe('safe (https://x.test)');
    expect(content.querySelector('.md-link-blocked')!.textContent).toBe('bad (blocked link: javascript:alert(1))');
    expect(content.querySelector('.md-image')!.textContent).toBe('Image not loaded: alt (https://x.test/i.png)');
  });
  it.each([['javascript:x', true], ['JAVASCRIPT:x', true], ['java\tscript:x', true], [' data:text/html,x', true], ['file:///etc', true], ['vbscript:x', true], ['https://x', false], ['HTTP://x', false], ['mailto:a@b', false], ['chapter.md', false], ['#top', false]])('labels %j as unsafe: %s', (url, unsafe) => {
    expect(linkIsUnsafe(url)).toBe(unsafe);
  });
  it('leaves entities and unfamiliar syntax literal, and hides only the escape backslash', () => {
    const {content} = render('A &amp; B \\* C :smile:');
    expect(content.textContent).toBe('A &amp; B * C :smile:');
  });
  it('keeps every text node a verbatim slice with Unicode, em dashes and CRLF-normalized positions', () => {
    const lf = '# Écriture 🦊\n\nA 👩🏽‍🚀 fragment — kept.\nNext e\u0301 line.\n';
    const word = at(lf, 'fragment');
    const {content, marked} = render(lf, [mark('x', ...word)]);
    expect(marked.get('x')!.textContent).toBe('fragment');
    expect(content.querySelector('p')!.textContent).toBe('A 👩🏽‍🚀 fragment — kept.\nNext e\u0301 line.');
  });
  it('marks exact words through nested inline syntax and splits across formatting', () => {
    const text = 'Plain **bold word** end.';
    const [from] = at(text, 'word');
    const {content} = render(text, [mark('inner', from, from + 4), mark('span', text.indexOf('Plain'), text.indexOf(' end'))]);
    expect(content.querySelector('strong [data-review-id="inner"]')!.textContent).toBe('word');
    expect([...content.querySelectorAll('[data-review-id="span"]')].map(n => n.textContent).join('|')).toBe('Plain |bold |word');
    expect(content.textContent).toBe('Plain bold word end.');
  });
  it('gives markup-only and spacing suggestions a block-scoped control, never a misplaced mark', () => {
    const text = '# Title\n\nSome **bold** text.\n\n[l](https://x.test)\n';
    const hash = text.indexOf('#'), stars = text.indexOf('**');
    const {content, marked} = render(text, [mark('hash', hash, hash + 1), mark('stars', stars, stars + 2)]);
    expect(marked.get('hash')!.tagName).toBe('BUTTON');
    expect(marked.get('hash')!.previousElementSibling!.textContent!.trim()).toBe('Title');
    expect(marked.get('stars')!.previousElementSibling!.tagName).toBe('P');
    expect(content.querySelectorAll('span[data-review-id]')).toHaveLength(0);
    expect(marked.get('hash')!.textContent).toBe('Formatting suggestion: open it');
  });
  it('places a suggestion before the body in a control at the top', () => {
    const text = '---\ntitle: x\n---\nBody words.\n';
    const body = frontmatterEnd(text)!;
    const {content, marked} = renderMarkdown(text, [{from: body, to: text.length}], [mark('fm', text.indexOf('title'), text.indexOf('title') + 5)]);
    expect(content.firstElementChild).toBe(marked.get('fm'));
    expect(content.textContent).not.toContain('title: x');
  });
  it('shows an insertion as a point with no added text', () => {
    const text = 'One two.';
    const {content, marked} = render(text, [mark('i', 3, 3, 'insert')]);
    expect(marked.get('i')!.className).toBe('cm-review-point');
    expect(content.textContent).toBe(text);
  });
  it('keeps overlapping alternatives nested, each still openable', () => {
    const text = 'in long grey sheets.';
    const {content} = render(text, [mark('all', ...at(text, 'long grey sheets'), 'replace', 'g'), mark('word', ...at(text, 'grey'), 'replace', 'g')]);
    expect(content.querySelector('[data-review-id="all"] [data-review-id="word"]')!.textContent).toBe('grey');
    expect(content.querySelector('[role="button"] [role="button"]')).toBeNull();
    const word=content.querySelector('[data-review-id="word"]')!;
    expect(word.getAttribute('role')).toBe('button');
    expect(word.getAttribute('aria-label')).toBeNull();
    expect(word.getAttribute('aria-description')).toContain('Open diff');
    expect(content.textContent).toBe(text);
  });
  it('renders parts separately so an open fence cannot swallow the next one, at exact positions', () => {
    const text = '```\nopen\n\nNext *part*';
    const next = text.indexOf('Next');
    const {content, marked} = renderMarkdown(text, [{from: 0, to: next - 2}, {from: next, to: text.length}], [mark('p', ...at(text, 'part'))]);
    expect(content.querySelector('em')!.textContent).toBe('part');
    expect(marked.get('p')!.textContent).toBe('part');
  });
});

describe('Markdown reader view', () => {
  const setup = (text: string, marks: ReviewMark[] = []) => {
    const open = vi.fn(), showSource = vi.fn();
    const reader = createMarkdownReader({label: 'Reading view', content: () => ({text, ranges: whole(text), marks}), open, showSource});
    document.body.append(reader.element);
    reader.element.hidden = false;
    reader.update();
    return {reader, open, showSource};
  };
  const key = (element: HTMLElement, code: string) => element.dispatchEvent(new KeyboardEvent('keydown', {code, ctrlKey: true, metaKey: true, altKey: true, bubbles: true}));
  it('opens a mark on click and does nothing else', () => {
    const text = 'One two.';
    const {reader, open} = setup(text, [mark('a', 0, 3)]);
    reader.element.querySelector<HTMLElement>('[data-review-id="a"]')!.click();
    expect(open).toHaveBeenCalledExactlyOnceWith('a');
  });
  it('does not open on a modified click', () => {
    const {reader, open} = setup('One two.', [mark('a', 0, 3)]);
    reader.element.querySelector<HTMLElement>('[data-review-id]')!.dispatchEvent(new MouseEvent('click', {bubbles: true, shiftKey: true}));
    expect(open).not.toHaveBeenCalled();
  });
  it('steps with the keyboard, including markup-only suggestions and adjacent marks, and opens the one announced', () => {
    const text = '# T\n\nword. tail';
    const {reader, open} = setup(text, [mark('hash', 0, 1), mark('word', ...at(text, 'word')), mark('dot', ...at(text, '.'))]);
    key(reader.element, 'KeyO');
    expect(open).not.toHaveBeenCalled();
    for (const id of ['hash', 'word', 'dot', 'hash']) {
      key(reader.element, 'BracketRight');
      key(reader.element, 'KeyO');
      expect(open).toHaveBeenLastCalledWith(id);
    }
    key(reader.element, 'BracketLeft');
    key(reader.element, 'KeyO');
    expect(open).toHaveBeenLastCalledWith('dot');
    expect(reader.element.querySelector('.md-review-current')!.textContent).toBe('.');
    expect(reader.element.querySelectorAll('[data-review-id][tabindex="0"]')).toHaveLength(2);
  });
  it('falls back to Source over the Reading limit, cutting nothing and rendering nothing', () => {
    const text = 'x'.repeat(READING_LIMIT_BYTES + 1);
    const {reader, showSource} = setup(text);
    expect(reader.element.textContent).toContain('over 2 MiB');
    expect(reader.element.textContent!.length).toBeLessThan(400);
    [...reader.element.querySelectorAll('button')].find(n => n.textContent === 'Show Source')!.click();
    expect(showSource).toHaveBeenCalledOnce();
  });
  it('renders right at the Reading limit', () => {
    const {reader} = setup('x'.repeat(READING_LIMIT_BYTES));
    expect(reader.element.querySelector('.markdown-reader-content p')).toBeTruthy();
  });
});

describe('shared frontmatter boundary', () => {
  it.each([['---\nt: 1\n---\nBody', 13], ['---\nt: 1\n---', 12], ['No frontmatter', 0], ['--- not\nthing', 0], ['---\nunfinished', null], ['---\n---\nB', 8]])('finds the body of %j', (text, end) => {
    expect(frontmatterEnd(text)).toBe(end);
  });
  it('shows author notes as notes while keeping exact text offsets', () => {
    const text = 'The world was *new* {>>wait, *what*<<} here.\n';
    const {content} = render(text);
    const notes = [...content.querySelectorAll('.md-author-comment')];
    expect(notes.map(node => node.textContent).join('')).toBe('{>>wait, what<<}');
    const tag = content.querySelector('.md-redpen-tag')!;
    expect(content.querySelectorAll('.md-redpen-tag')).toHaveLength(1);
    expect(tag.textContent).toBe('1'); expect(tag.getAttribute('aria-label')).toBe('Note 1: wait, *what*');
    content.querySelector('.md-redpen-tag-wrap')!.remove();
    expect(content.textContent).toContain('The world was new {>>wait, what<<} here.');
  });
  it('brackets X marks and numbers them with the same tags as Source', () => {
    const {content} = render('Rain {>>why<<} fell. {==She *waited*.==}{>>Removal requested: slow<<}\n');
    expect([...content.querySelectorAll('.md-redpen-tag')].map(node => node.textContent)).toEqual(['1', '✕ 2']);
    expect(content.querySelectorAll('.md-redpen-bracket-open')).toHaveLength(1);
    expect(content.querySelectorAll('.md-redpen-bracket-close')).toHaveLength(1);
    expect([...content.querySelectorAll('.md-redpen-removal')].map(node => node.textContent).join('')).toBe('She waited.');
  });
  it('shows a note’s words from its tag, and one switch hides every mark and is remembered', () => {
    localStorage.clear();
    const text = 'Rain. {==She waited.==}{>>colder<<} Bells.\n\n{>>whole scene is slow<<}\n';
    const reader = createMarkdownReader({label: 'Reading view', content: () => ({text, ranges: [{from: 0, to: text.length}]}), showSource() {}});
    reader.update(); document.body.append(reader.element);
    const tag = reader.element.querySelector<HTMLButtonElement>('.md-redpen-tag')!, bubble = tag.nextElementSibling as HTMLElement;
    expect(bubble.hidden).toBe(true); tag.click();
    expect(bubble.hidden).toBe(false); expect(bubble.textContent).toBe('colder'); expect(tag.getAttribute('aria-expanded')).toBe('true');
    tag.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape', bubbles: true, cancelable: true})); expect(bubble.hidden).toBe(true);
    const toggle = reader.element.querySelector<HTMLButtonElement>('.md-marks-switch')!;
    expect(toggle.textContent).toBe('Hide 2 marks'); toggle.click();
    expect(toggle.textContent).toBe('Show 2 marks');
    expect(reader.element.querySelector('.md-redpen-tag, .md-redpen-passage')).toBeNull();
    expect([...reader.element.querySelectorAll('p')].filter(p => p.closest('.markdown-reader-content')).map(p => p.hidden)).toEqual([false, true]);
    const again = createMarkdownReader({label: 'Reading view', content: () => ({text, ranges: [{from: 0, to: text.length}]}), showSource() {}});
    again.update(); expect(again.element.querySelector('.md-redpen-tag')).toBeNull();
    localStorage.clear(); reader.element.remove();
  });
  it('keeps a suggestion on hidden note markup reachable', () => {
    const text = 'Rain. {==She waited.==}{>>colder<<} Bells.\n', from = text.indexOf('{>>');
    const {content} = renderMarkdown(text, [{from: 0, to: text.length}], [{id: 'n', from, to: text.indexOf(' Bells'), kind: 'delete'} as never]);
    expect(content.querySelector('.md-markup-suggestion')).toBeTruthy();
  });
  it('underlines red-pen marked words and hides their delimiters', () => {
    const {content} = render('Rain. {==She waited.==}{>>colder<<} Bells.\n');
    expect([...content.querySelectorAll('.md-redpen-passage')].map(node => node.textContent)).toEqual(['She waited.']);
    expect([...content.querySelectorAll('.md-redpen-delimiter')].map(node => node.textContent)).toEqual(['{==', '==}']);
    expect([...content.querySelectorAll('.md-author-comment')].map(node => node.textContent)).toEqual(['{>>colder<<}']);
  });
});
