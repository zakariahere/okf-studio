// Frontmatter reading and surgical writing (OKF section 4).
//
// Reading follows the reference validator: the block starts at a first line
// that is exactly `---` and ends at the next such line.
//
// Writing is surgical on purpose. Section 4 says "when you change a file, do
// not rewrite the values that you did not change", so a patch replaces only
// the lines of the keys it touches. Every other byte, comments and unknown
// keys included, stays as the author wrote it. That keeps Git diffs small
// enough for a reviewer to read.

import { Document, isMap, isScalar, isSeq, parseDocument, Scalar, YAMLMap, YAMLSeq } from 'yaml';

const BOM = '﻿';

export type FrontmatterState = 'ok' | 'absent' | 'invalid' | 'duplicate' | 'unclosed';

export interface SplitResult {
  state: FrontmatterState;
  /** Why the block is not readable, for 'invalid' and 'unclosed'. */
  message?: string;
  duplicateKey?: string;
  duplicateLine?: number;
  meta: Record<string, unknown>;
  /** The YAML text between the two `---` lines. */
  yaml: string;
  /** Offsets into the text (after BOM removal) of the YAML block. */
  yamlStart: number;
  yamlEnd: number;
  body: string;
  bodyOffset: number;
  /** 1-based line of the first body line. */
  bodyLine: number;
  eol: '\n' | '\r\n';
  text: string;
}

export function stripBom(text: string): string {
  return text.startsWith(BOM) ? text.slice(1) : text;
}

interface Line {
  start: number;
  /** Offset just after the line content, before its terminator. */
  end: number;
  /** Offset of the next line. */
  next: number;
}

function scanLines(text: string): Line[] {
  const lines: Line[] = [];
  let pos = 0;
  while (pos <= text.length) {
    const nl = text.indexOf('\n', pos);
    if (nl === -1) {
      if (pos < text.length) lines.push({ start: pos, end: text.length, next: text.length });
      break;
    }
    const end = nl > pos && text[nl - 1] === '\r' ? nl - 1 : nl;
    lines.push({ start: pos, end, next: nl + 1 });
    pos = nl + 1;
  }
  return lines;
}

export function splitFrontmatter(input: string): SplitResult {
  const text = stripBom(input);
  const eol: '\n' | '\r\n' = text.includes('\r\n') ? '\r\n' : '\n';
  const base = { meta: {}, yaml: '', yamlStart: 0, yamlEnd: 0, eol, text };
  const lines = scanLines(text);
  if (lines.length === 0 || text.slice(lines[0].start, lines[0].end) !== '---') {
    return { ...base, state: 'absent', body: text, bodyOffset: 0, bodyLine: 1 };
  }
  for (let i = 1; i < lines.length; i++) {
    if (text.slice(lines[i].start, lines[i].end) !== '---') continue;
    const yamlStart = lines[0].next;
    const yamlEnd = lines[i].start;
    const yaml = text.slice(yamlStart, yamlEnd);
    const bodyOffset = lines[i].next;
    const common = {
      ...base, yaml, yamlStart, yamlEnd,
      body: text.slice(bodyOffset), bodyOffset, bodyLine: i + 2,
    };
    const doc = parseDocument(yaml, { uniqueKeys: true, version: '1.2', schema: 'core' });
    const duplicate = doc.errors.find((e) => e.code === 'DUPLICATE_KEY');
    if (duplicate) {
      const key = (/^[^:\n]*/.exec(yaml.slice(duplicate.pos[0])) ?? [''])[0].trim().replace(/^["']|["']$/g, '');
      return {
        ...common, state: 'duplicate', duplicateKey: key,
        duplicateLine: (duplicate.linePos?.[0]?.line ?? 1) + 1,
      };
    }
    if (doc.errors.length > 0) {
      return { ...common, state: 'invalid', message: `invalid YAML (${doc.errors[0].message.split('\n')[0]})` };
    }
    let meta: unknown;
    try {
      meta = doc.toJS();
    } catch (err) {
      return { ...common, state: 'invalid', message: `invalid YAML (${String(err)})` };
    }
    if (meta === null || meta === undefined) meta = {};
    if (typeof meta !== 'object' || Array.isArray(meta)) {
      return { ...common, state: 'invalid', message: 'frontmatter is not a YAML mapping' };
    }
    return { ...common, state: 'ok', meta: meta as Record<string, unknown> };
  }
  return {
    ...base, state: 'unclosed', message: 'the closing --- line is missing',
    body: '', bodyOffset: text.length, bodyLine: lines.length + 1,
  };
}

// ---- writing ---------------------------------------------------------------

/** Keys in the order a new one is inserted. Existing keys never move. */
const CANONICAL_ORDER = [
  'okf_version', 'type', 'title', 'description', 'license', 'resource', 'tags', 'status',
  'superseded_by', 'runtime', 'parameters', 'computation', 'executor', 'attester',
  'stale_after', 'generated', 'verified', 'usage_window', 'sources',
];

/** Values that the specification asks producers to quote (section 4). */
const QUOTED_PATHS = /^(generated\.(by|at)|verified\.\d+\.(by|at)|stale_after|okf_version|sources\.\d+\.(author|last_modified)|usage_window\.(from|to)|sources\.\d+\.usage_window\.(from|to))$/;
/** Collections written on one line, as the OKF templates write them. */
const FLOW_PATHS = /^(tags|generated|verified\.\d+|usage_window|parameters\.\d+|executor\.receipt)$/;

function styleNode(node: unknown, path: string): void {
  if (isScalar(node)) {
    if (typeof node.value === 'string' && QUOTED_PATHS.test(path)) node.type = Scalar.QUOTE_DOUBLE;
    return;
  }
  if (isMap(node)) {
    if (FLOW_PATHS.test(path)) node.flow = true;
    for (const pair of (node as YAMLMap).items) {
      const key = isScalar(pair.key) ? String(pair.key.value) : '';
      styleNode(pair.value, path ? `${path}.${key}` : key);
    }
    return;
  }
  if (isSeq(node)) {
    if (FLOW_PATHS.test(path)) node.flow = true;
    (node as YAMLSeq).items.forEach((item, index) => styleNode(item, `${path}.${index}`));
  }
}

/** Serialize one top-level key in the house style of the OKF templates. */
export function emitKey(key: string, value: unknown): string {
  const doc = new Document({ [key]: value }, { version: '1.2' });
  styleNode(doc.contents, '');
  return doc.toString({ lineWidth: 0, flowCollectionPadding: true, indentSeq: true }).replace(/\n+$/, '');
}

interface KeySpan {
  key: string;
  /** Line indexes into the YAML block, end exclusive. */
  from: number;
  to: number;
}

function keySpans(yaml: string): { spans: KeySpan[]; lines: string[] } | null {
  const doc = parseDocument(yaml, { uniqueKeys: false, version: '1.2', schema: 'core' });
  if (doc.errors.length > 0) return null;
  const lines = yaml.split('\n');
  if (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();
  if (doc.contents === null) return { spans: [], lines };
  if (!isMap(doc.contents)) return null;
  const lineOf = (offset: number): number => {
    let line = 0;
    for (let i = 0; i < offset && i < yaml.length; i++) if (yaml[i] === '\n') line++;
    return line;
  };
  const spans: KeySpan[] = [];
  for (const pair of doc.contents.items) {
    const keyNode = pair.key as { range?: [number, number, number]; value?: unknown } | null;
    const valueNode = pair.value as { range?: [number, number, number] } | null;
    if (!keyNode?.range) return null;
    const from = lineOf(keyNode.range[0]);
    const lastOffset = valueNode?.range ? Math.max(valueNode.range[1] - 1, keyNode.range[0]) : keyNode.range[1] - 1;
    spans.push({ key: String(keyNode.value), from, to: lineOf(lastOffset) + 1 });
  }
  return { spans, lines };
}

/**
 * Apply changes to the frontmatter of a file. A value of `undefined` removes
 * the key. Keys that are not named keep their exact text.
 */
export function patchFrontmatter(input: string, changes: Record<string, unknown>): string {
  const split = splitFrontmatter(input);
  const eol = split.eol;
  if (split.state === 'absent') {
    const keys = orderKeys(Object.keys(changes).filter((k) => changes[k] !== undefined));
    const block = keys.map((k) => emitKey(k, changes[k])).join('\n');
    const out = `---\n${block}\n---\n${split.text.startsWith('\n') || split.text === '' ? '' : '\n'}${split.text.replace(/\r\n/g, '\n')}`;
    return eol === '\r\n' ? out.replace(/\n/g, '\r\n') : out;
  }
  if (split.state !== 'ok') throw new Error(`The frontmatter cannot be edited: ${split.message ?? split.state}`);
  const yaml = split.yaml.replace(/\r\n/g, '\n');
  const parsed = keySpans(yaml);
  if (!parsed) throw new Error('The frontmatter cannot be edited safely.');
  const { spans } = parsed;
  let lines = parsed.lines;

  // Replace and delete from the bottom up, so earlier line numbers stay valid.
  const existing = new Set(spans.map((s) => s.key));
  for (const span of [...spans].sort((a, b) => b.from - a.from)) {
    if (!(span.key in changes)) continue;
    const value = changes[span.key];
    const replacement = value === undefined ? [] : emitKey(span.key, value).split('\n');
    lines = [...lines.slice(0, span.from), ...replacement, ...lines.slice(span.to)];
  }
  // Insert new keys at their canonical place.
  for (const key of orderKeys(Object.keys(changes))) {
    if (existing.has(key) || changes[key] === undefined) continue;
    const fresh = keySpans(lines.join('\n') + '\n');
    const rank = CANONICAL_ORDER.indexOf(key);
    let at = lines.length;
    if (fresh && rank !== -1) {
      const later = fresh.spans.find((s) => {
        const r = CANONICAL_ORDER.indexOf(s.key);
        return r !== -1 && r > rank;
      });
      if (later) at = later.from;
    }
    lines = [...lines.slice(0, at), ...emitKey(key, changes[key]).split('\n'), ...lines.slice(at)];
  }
  const block = lines.length > 0 ? lines.join(eol) + eol : '';
  return split.text.slice(0, split.yamlStart) + block + split.text.slice(split.yamlEnd);
}

function orderKeys(keys: string[]): string[] {
  const rank = (k: string) => {
    const r = CANONICAL_ORDER.indexOf(k);
    return r === -1 ? CANONICAL_ORDER.length : r;
  };
  return [...keys].sort((a, b) => rank(a) - rank(b));
}

/**
 * Append one verification event. The existing events keep their exact text,
 * because they are history (section 5.3) and no reviewer wants to see them
 * reformatted in a diff.
 */
export function appendVerified(input: string, event: { by: string; at: string }): string {
  const split = splitFrontmatter(input);
  if (split.state !== 'ok') throw new Error('The frontmatter cannot be edited.');
  const yaml = split.yaml.replace(/\r\n/g, '\n');
  const parsed = keySpans(yaml);
  const span = parsed?.spans.find((s) => s.key === 'verified');
  const line = `{ by: ${JSON.stringify(event.by)}, at: ${JSON.stringify(event.at)} }`;
  if (parsed && span) {
    const block = parsed.lines.slice(span.from, span.to);
    const item = block.slice(1).find((l) => /^\s*-\s/.test(l));
    if (/^verified:\s*(#.*)?$/.test(block[0]) && item) {
      const indent = item.match(/^\s*/)![0];
      const lines = [...parsed.lines.slice(0, span.to), `${indent}- ${line}`, ...parsed.lines.slice(span.to)];
      return split.text.slice(0, split.yamlStart) + lines.join(split.eol) + split.eol + split.text.slice(split.yamlEnd);
    }
  }
  const previous = split.meta.verified;
  const events = previous === undefined || previous === null || previous === ''
    ? []
    : Array.isArray(previous) ? previous : [previous];
  return patchFrontmatter(input, { verified: [...events, event] });
}

/** Replace the body and keep the frontmatter block byte for byte. */
export function replaceBody(input: string, body: string): string {
  const split = splitFrontmatter(input);
  const normalized = split.eol === '\r\n' ? body.replace(/\r?\n/g, '\r\n') : body;
  return split.text.slice(0, split.bodyOffset) + normalized;
}
