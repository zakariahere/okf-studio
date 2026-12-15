// Markdown rendering and block-level editing.
//
// The body of a concept is treated as a list of top-level blocks (a heading,
// a paragraph, a list, a table, a code block). A person edits one block at a
// time, and only the lines of that block change in the file. The other blocks
// keep their exact text, which is what OKF asks of a producer (section 4).

import MarkdownIt from 'markdown-it';
import { footnoteDefinition } from './util';

export type BlockKind = 'heading' | 'paragraph' | 'list' | 'table' | 'code' | 'quote' | 'rule' | 'footnotes' | 'other';

export interface Block {
  index: number;
  kind: BlockKind;
  /** Line range in the body, end exclusive. */
  from: number;
  to: number;
  raw: string;
  html: string;
  /** Heading level, for headings. */
  level?: number;
  /** The sanctioned computation of an Attested Computation: never edited here. */
  locked?: boolean;
}

export interface RenderContext {
  /** Footnote label -> number shown to the reader. */
  citations: Map<string, number>;

}

const md = new MarkdownIt({ html: false, linkify: false, typographer: false });

// `[^label]` becomes a citation chip. OKF binds the label to a sources[].id
// (section 5.1), so the footnote text itself never needs to be parsed.
md.inline.ruler.before('link', 'okf_citation', (state, silent) => {
  const src = state.src;
  if (src.charCodeAt(state.pos) !== 0x5b || src.charCodeAt(state.pos + 1) !== 0x5e) return false;
  const end = src.indexOf(']', state.pos + 2);
  if (end === -1) return false;
  const label = src.slice(state.pos + 2, end);
  if (!label || /\s/.test(label)) return false;
  if (!silent) {
    const token = state.push('okf_citation', 'sup', 0);
    token.meta = { label };
  }
  state.pos = end + 1;
  return true;
});

md.renderer.rules.okf_citation = (tokens, idx, _options, env) => {
  const label = String((tokens[idx].meta as { label: string }).label);
  const known = (env as RenderContext | undefined)?.citations?.get(label);
  const text = known === undefined ? '?' : String(known);
  const cls = known === undefined ? 'cite cite-missing' : 'cite';
  return `<sup class="${cls}" data-cite="${md.utils.escapeHtml(label)}" tabindex="0" role="button">${text}</sup>`;
};

const defaultLinkOpen = md.renderer.rules.link_open
  ?? ((tokens, idx, options, _env, self) => self.renderToken(tokens, idx, options));
md.renderer.rules.link_open = (tokens, idx, options, env, self) => {
  const href = String(tokens[idx].attrGet('href') ?? '');
  tokens[idx].attrSet('data-href', String(href));
  if (/^[a-z][a-z0-9+.-]*:/i.test(href)) {
    tokens[idx].attrSet('target', '_blank');
    tokens[idx].attrSet('rel', 'noopener noreferrer');
  }
  return defaultLinkOpen(tokens, idx, options, env, self);
};

md.renderer.rules.table_open = () => '<div class="table-scroll"><table>';
md.renderer.rules.table_close = () => '</table></div>';

const KINDS: Record<string, BlockKind> = {
  heading_open: 'heading', paragraph_open: 'paragraph', bullet_list_open: 'list',
  ordered_list_open: 'list', table_open: 'table', fence: 'code', code_block: 'code',
  blockquote_open: 'quote', hr: 'rule',
};

export function renderInline(text: string): string {
  return md.renderInline(text, { citations: new Map() });
}

export function renderMarkdown(text: string, context: RenderContext): string {
  return md.render(text, context as never);
}

/** Split a body into top-level blocks and render each one. */
export function splitBlocks(body: string, context: RenderContext, lockComputation = false): Block[] {
  const normalized = body.replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');
  const tokens = md.parse(normalized, context as never);
  const blocks: Block[] = [];
  let computationLevel: number | null = null;
  let lockedOne = false;
  for (const token of tokens) {
    if (token.level !== 0 || !token.map || !(token.type in KINDS)) continue;
    const [from, to] = token.map;
    let end = to;
    while (end > from + 1 && lines[end - 1].trim() === '') end--;
    const raw = lines.slice(from, end).join('\n');
    let kind = KINDS[token.type];
    if (kind === 'paragraph' && raw.split('\n').every((l) => footnoteDefinition(l) !== null)) kind = 'footnotes';
    const block: Block = { index: blocks.length, kind, from, to: end, raw, html: '' };
    if (kind === 'heading') {
      block.level = Number(token.tag.slice(1));
      const name = raw.replace(/^#+\s*/, '').replace(/\s*#*\s*$/, '').trim().toLowerCase();
      if (computationLevel !== null && block.level <= computationLevel) computationLevel = null;
      else if (computationLevel === null && name === 'computation') computationLevel = block.level;
    }
    if (lockComputation && kind === 'code' && computationLevel !== null && !lockedOne) {
      block.locked = true;
      lockedOne = true;
    }
    block.html = kind === 'footnotes' ? '' : md.render(raw, context as never);
    blocks.push(block);
  }
  return blocks;
}

function bodyLines(body: string): string[] {
  return body.replace(/\r\n/g, '\n').split('\n');
}

/** Replace the lines of one block. An empty replacement removes the block. */
export function replaceBlock(body: string, block: Pick<Block, 'from' | 'to'>, raw: string): string {
  const lines = bodyLines(body);
  const next = raw.replace(/\r\n/g, '\n').replace(/\n+$/, '');
  if (next.trim() === '') {
    let to = block.to;
    while (to < lines.length && lines[to].trim() === '') to++;
    return [...lines.slice(0, block.from), ...lines.slice(to)].join('\n');
  }
  return [...lines.slice(0, block.from), ...next.split('\n'), ...lines.slice(block.to)].join('\n');
}

/** Insert a new block after the given one, or at the top when it is null. */
export function insertBlock(body: string, after: Pick<Block, 'to'> | null, raw: string): string {
  const lines = bodyLines(body);
  const at = after ? after.to : 0;
  const before = lines.slice(0, at);
  const rest = lines.slice(at);
  while (rest.length > 0 && rest[0].trim() === '') rest.shift();
  const middle = [...(before.length > 0 && before[before.length - 1].trim() !== '' ? [''] : []), ...raw.replace(/\n+$/, '').split('\n'), ''];
  return [...before, ...middle, ...rest].join('\n');
}

/** Swap a block with its neighbour. */
export function moveBlock(body: string, blocks: Block[], index: number, direction: -1 | 1): string {
  const a = blocks[Math.min(index, index + direction)];
  const b = blocks[Math.max(index, index + direction)];
  if (!a || !b) return body;
  const lines = bodyLines(body);
  const gap = lines.slice(a.to, b.from);
  return [...lines.slice(0, a.from), ...lines.slice(b.from, b.to), ...gap, ...lines.slice(a.from, a.to), ...lines.slice(b.to)].join('\n');
}

/**
 * Keep the footnote definitions at the end of a body in step with the sources.
 * A definition exists for each cited source and uses the source title, as the
 * OKF templates do. Definitions of labels that are no longer cited are removed.
 */
export function syncFootnotes(body: string, cited: string[], titles: Map<string, string>): string {
  const lines = bodyLines(body);
  const kept: string[] = [];
  const existing = new Map<string, string>();
  for (const line of lines) {
    const label = footnoteDefinition(line);
    if (label !== null) existing.set(label, line);
    else kept.push(line);
  }
  while (kept.length > 0 && kept[kept.length - 1].trim() === '') kept.pop();
  const definitions = cited
    .filter((label) => existing.has(label) || titles.has(label))
    .map((label) => existing.get(label) ?? `[^${label}]: ${titles.get(label)}`);
  const unchanged = definitions.length === existing.size && definitions.every((d) => [...existing.values()].includes(d));
  if (unchanged) return body.replace(/\r\n/g, '\n');
  return [...kept, ...(definitions.length > 0 ? ['', ...definitions] : []), ''].join('\n');
}

// ---- tables ----------------------------------------------------------------

export interface TableData {
  header: string[];
  rows: string[][];
}

function splitRow(line: string): string[] {
  let text = line.trim();
  if (text.startsWith('|')) text = text.slice(1);
  if (text.endsWith('|') && !text.endsWith('\\|')) text = text.slice(0, -1);
  return text.split(/(?<!\\)\|/).map((cell) => cell.trim().replace(/\\\|/g, '|'));
}

export function parseTable(raw: string): TableData | null {
  const lines = raw.split('\n').filter((l) => l.trim() !== '');
  if (lines.length < 2 || !/^\s*\|?\s*:?-{1,}/.test(lines[1])) return null;
  const header = splitRow(lines[0]);
  const rows = lines.slice(2).map((line) => {
    const cells = splitRow(line);
    while (cells.length < header.length) cells.push('');
    return cells.slice(0, header.length);
  });
  return { header, rows };
}

export function emitTable(table: TableData): string {
  const cell = (text: string) => text.replace(/\|/g, '\\|').replace(/\n/g, ' ').trim();
  const row = (cells: string[]) => `| ${cells.map(cell).join(' | ')} |`;
  return [row(table.header), `|${table.header.map(() => '---').join('|')}|`, ...table.rows.map(row)].join('\n');
}
