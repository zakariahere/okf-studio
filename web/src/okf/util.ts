// Value rules shared by the reader and the validator (OKF sections 5, 6, 11.2).

export const DATETIME_RE = /^\d{4}-\d{2}-\d{2}[Tt]\d{2}:\d{2}:\d{2}(\.\d+)?([Zz]|[+-]\d{2}:\d{2})$/;
export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
export const ACTOR_RE = /^([^\s/:]+\/\S+|[A-Za-z][A-Za-z0-9+.-]*:\S+)$/;
export const SPDX_RE = /^[A-Za-z0-9.+-]+( (AND|OR|WITH) [A-Za-z0-9.+-]+)*$/;
export const SCHEME_RE = /^[a-zA-Z][a-zA-Z0-9+.-]*:/;
const LINK_RE = /(?<!!)\[[^\]]*\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g;
const FOOTNOTE_RE = /\[\^([^\]\s]+)\]/g;
const FOOTNOTE_DEF_RE = /^\[\^([^\]\s]+)\]:/;
const INLINE_CODE_RE = /`[^`]*`/g;
const HEADING_RE = /^(#{1,6})\s+(.*?)\s*#*\s*$/;

/** Section 11.2: null, an empty string and an empty list mean an absent key. */
export function blank(value: unknown): boolean {
  return value === null || value === undefined || value === '' || (Array.isArray(value) && value.length === 0);
}

/** Section 11.2: one item stands for a list with one item. */
export function asList(value: unknown): unknown[] {
  if (blank(value)) return [];
  return Array.isArray(value) ? value : [value];
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The two RFC 3339 forms of section 5. A date means 00:00 UTC on that day. */
export function parseTimestamp(value: unknown): number | null {
  if (typeof value !== 'string') return null;
  if (DATE_RE.test(value)) {
    const ms = Date.parse(`${value}T00:00:00Z`);
    return Number.isNaN(ms) || !sameDay(value, ms) ? null : ms;
  }
  if (DATETIME_RE.test(value)) {
    const ms = Date.parse(value.toUpperCase());
    return Number.isNaN(ms) ? null : ms;
  }
  return null;
}

// Date.parse accepts 2026-02-31 and rolls it over; the reference rejects it.
function sameDay(text: string, ms: number): boolean {
  return new Date(ms).toISOString().slice(0, 10) === text;
}

/** A scalar `tags` value is one tag; it is never split at commas. */
export function asTags(value: unknown): string[] {
  return asList(value).filter((t) => !blank(t)).map((t) => String(t));
}

export interface ProseLine {
  /** 0-based offset from the first body line. */
  offset: number;
  text: string;
  raw: string;
}

/** Body lines outside fenced and indented code, with inline code removed. */
export function proseLines(body: string): ProseLine[] {
  const out: ProseLine[] = [];
  let fence: string | null = null;
  body.split('\n').forEach((rawLine, offset) => {
    const line = rawLine.replace(/\r$/, '');
    const stripped = line.trimStart();
    if (fence === null && (stripped.startsWith('```') || stripped.startsWith('~~~'))) {
      fence = stripped.slice(0, 3);
      return;
    }
    if (fence !== null) {
      if (stripped.startsWith(fence)) fence = null;
      return;
    }
    if (line.startsWith('    ') || line.startsWith('\t')) return;
    out.push({ offset, text: line.replace(INLINE_CODE_RE, ''), raw: line });
  });
  return out;
}

export function linkTargets(line: string): string[] {
  return [...line.matchAll(LINK_RE)].map((m) => m[1]);
}

export function footnoteLabels(line: string): string[] {
  return [...line.matchAll(FOOTNOTE_RE)].map((m) => m[1]);
}

export function footnoteDefinition(line: string): string | null {
  const match = FOOTNOTE_DEF_RE.exec(line);
  return match ? match[1] : null;
}

/**
 * Count fenced code blocks in the Computation section (section 10.3). The
 * section starts at a heading named Computation at any level and ends at the
 * next heading of the same or a higher level.
 */
export function computationFences(body: string): number {
  let level: number | null = null;
  let count = 0;
  let fence: string | null = null;
  for (const rawLine of body.split('\n')) {
    const line = rawLine.replace(/\r$/, '');
    const stripped = line.trimStart();
    if (fence !== null) {
      if (stripped.startsWith(fence)) fence = null;
      continue;
    }
    if (stripped.startsWith('```') || stripped.startsWith('~~~')) {
      fence = stripped.slice(0, 3);
      if (level !== null) count++;
      continue;
    }
    const match = HEADING_RE.exec(line);
    if (match) {
      const depth = match[1].length;
      if (level !== null && depth <= level) break;
      if (level === null && match[2].trim().toLowerCase() === 'computation') level = depth;
    }
  }
  return count;
}

export function versionTuple(value: unknown): number[] | null {
  const parts = String(value).split('.').map((p) => (/^\d+$/.test(p) ? Number(p) : NaN));
  return parts.some(Number.isNaN) ? null : parts;
}

export function compareTuples(a: number[], b: number[]): number {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] ?? -1) - (b[i] ?? -1);
    if (d !== 0) return d;
  }
  return 0;
}

// ---- paths (section 6) -----------------------------------------------------

export function dirname(path: string): string {
  const i = path.lastIndexOf('/');
  return i === -1 ? '' : path.slice(0, i);
}

export function basename(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1);
}

/** Join and normalize. Returns null when the result leaves the bundle root. */
export function normalizeJoin(base: string, relative: string): string | null {
  const parts: string[] = base ? base.split('/') : [];
  for (const segment of relative.split('/')) {
    if (segment === '' || segment === '.') continue;
    if (segment === '..') {
      if (parts.length === 0) return null;
      parts.pop();
    } else {
      parts.push(segment);
    }
  }
  return parts.join('/');
}

/** A link from one bundle file to another, written relative to the file. */
export function relativeLink(fromPath: string, toPath: string): string {
  const from = dirname(fromPath) ? dirname(fromPath).split('/') : [];
  const to = toPath.split('/');
  let shared = 0;
  while (shared < from.length && shared < to.length - 1 && from[shared] === to[shared]) shared++;
  const up = from.slice(shared).map(() => '..');
  return [...up, ...to.slice(shared)].join('/').replace(/ /g, '%20');
}

export type Resolution =
  | { kind: 'external' }
  | { kind: 'found'; path: string }
  | { kind: 'fallback'; path: string }
  | { kind: 'missing'; path: string | null };

export interface PathIndex {
  files: Set<string>;
  dirs: Set<string>;
}

export function buildPathIndex(paths: Iterable<string>): PathIndex {
  const files = new Set<string>();
  const dirs = new Set<string>(['']);
  for (const path of paths) {
    files.add(path);
    let dir = dirname(path);
    while (dir && !dirs.has(dir)) {
      dirs.add(dir);
      dir = dirname(dir);
    }
  }
  return { files, dirs };
}

/** Resolve a link target or a path field with the rules of section 6. */
export function resolvePath(
  index: PathIndex, source: string, target: string, field: boolean, rootFallback: boolean,
): Resolution {
  if (SCHEME_RE.test(target) || target.startsWith('//')) return { kind: 'external' };
  let clean = target.split('#', 1)[0].split('?', 1)[0];
  try {
    clean = decodeURIComponent(clean);
  } catch {
    // Keep the text as written when the percent-encoding is not valid.
  }
  if (!clean) return { kind: 'found', path: source };
  const base = clean.startsWith('/') ? '' : dirname(source);
  const candidate = normalizeJoin(base, clean.replace(/^\/+/, ''));
  if (candidate === null) return { kind: 'external' };
  if (index.files.has(candidate) || index.dirs.has(candidate)) return { kind: 'found', path: candidate };
  if (field && rootFallback && !clean.startsWith('/')) {
    const alternative = normalizeJoin('', clean);
    if (alternative !== null && (index.files.has(alternative) || index.dirs.has(alternative))) {
      return { kind: 'fallback', path: alternative };
    }
  }
  return { kind: 'missing', path: candidate };
}
