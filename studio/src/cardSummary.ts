import {isMap, isNode, isScalar, parseDocument} from 'yaml';
import {inspectDetails} from './documentDetails';

/**
 * A writer's own summary of a scene lives in that scene's document details, as `synopsis`.
 * It travels with the Markdown file (GitHub included), and exports already leave details out.
 */
const KEY = 'synopsis';
const UNSAFE = 'This scene’s document details could not be read safely, so the summary was not saved. Open the scene and check the lines between the --- marks.';

export function readSummary(source: string): string {
  const entry = inspectDetails(source).entries.find(([key]) => key === KEY);
  return typeof entry?.[1] === 'string' ? entry[1].trim() : '';
}

/** Change only the summary line. Every other detail, comment and prose byte stays as it was, or this throws. */
export function withSummary(source: string, summary: string): string {
  const text = summary.replace(/\r\n|\r/g, '\n').trim();
  const mark = source.startsWith('\uFEFF') ? '\uFEFF' : '', plain = source.slice(mark.length);
  const eol = /\r\n|\r|\n/.exec(plain)?.[0] ?? '\n';
  // A JSON string is also a YAML string, so quotes, colons and line breaks need no special care.
  const line = `${KEY}: ${JSON.stringify(text)}`;
  const header = /^---[ \t]*(?:\r\n|\r|\n)([\s\S]*?)^---[ \t]*(?:\r\n|\r|\n|$)/m.exec(plain);
  if (!header || header.index !== 0) {
    if (inspectDetails(source).problem) throw new Error(UNSAFE);
    return text ? `${mark}---${eol}${line}${eol}---${eol}${plain}` : source;
  }
  const before = inspectDetails(source);
  if (before.problem || /\r(?!\n)/.test(header[1])) throw new Error(UNSAFE);
  const old = header[1].replace(/\r\n/g, '\n'), map = parseDocument(old, {uniqueKeys: true}).contents;
  if (!isMap(map)) throw new Error(UNSAFE);
  const pair = map.items.find(item => isScalar(item.key) && item.key.value === KEY);
  let next: string;
  if (pair) {
    const from = (pair.key as {range: [number, number, number]}).range[0];
    const to = isNode(pair.value) && pair.value.range ? pair.value.range[1] : from + old.slice(from).indexOf(':') + 1;
    if (text) next = old.slice(0, from) + line + (old[to - 1] === '\n' ? '\n' : '') + old.slice(to);
    else { const end = old[to - 1] === '\n' ? to : old.indexOf('\n', to) + 1; next = old.slice(0, from) + old.slice(end); }
  } else next = text ? `${old}${line}\n` : old;
  const start = plain.indexOf(header[1], header[0].indexOf('-') + 3), rest = plain.slice(start + header[1].length);
  // Details that held nothing but the summary go away with it.
  const result = !next.trim() ? mark + plain.slice(header[0].length) : mark + plain.slice(0, start) + next.replace(/\n/g, eol) + rest;
  const others = (entries: [string, unknown][]) => JSON.stringify(entries.filter(([key]) => key !== KEY));
  const after = inspectDetails(result);
  if (readSummary(result) !== text || (next.trim() && after.problem) || others(after.entries) !== others(before.entries)) throw new Error(UNSAFE);
  return result;
}
