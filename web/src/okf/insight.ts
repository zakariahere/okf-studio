// What a business reader needs from a bundle: who wrote and reviewed a page,
// what needs attention, how healthy a domain is, and what a change means.
// Nothing here changes OKF semantics; it only translates them.

import { diffWordsWithSpace } from 'diff';
import { compareAuthority } from './bundle';
import { splitFrontmatter } from './frontmatter';
import type { Bundle, Concept, Finding, TrustTier } from './model';
import { asList, asTags, basename, blank, dirname, isRecord } from './util';

// ---- actors (section 7) ----------------------------------------------------

export type ActorKind = 'human' | 'team' | 'process' | 'agent' | 'other';

export interface ActorView {
  kind: ActorKind;
  /** A name a person would recognise. */
  name: string;
  /** The actor exactly as the file records it. */
  raw: string;
}

function titleCase(text: string): string {
  return text.split(/[\s._-]+/).filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join(' ');
}

export function describeActor(raw: string, people: Map<string, string> = new Map()): ActorView {
  const scheme = /^([A-Za-z][A-Za-z0-9+.-]*):(.+)$/.exec(raw);
  if (scheme) {
    const [, name, id] = scheme;
    if (name === 'human') return { kind: 'human', name: people.get(id.toLowerCase()) ?? titleCase(id.split('@')[0]), raw };
    if (name === 'team') return { kind: 'team', name: `${titleCase(id)} team`, raw };
    if (name === 'process') return { kind: 'process', name: `Automated check (${id})`, raw };
    return { kind: 'other', name: raw, raw };
  }
  const agent = /^([^\s/:]+)\/(\S+)$/.exec(raw);
  if (agent) return { kind: 'agent', name: `AI assistant (${agent[1]})`, raw };
  return { kind: 'other', name: raw, raw };
}

// ---- trust in plain words --------------------------------------------------

export type Attention = 'overdue' | 'changed' | 'unreviewed' | 'draft' | 'due-soon' | 'machine-only';

export const ATTENTION_LABEL: Record<Attention, string> = {
  overdue: 'Review overdue',
  changed: 'Changed since last review',
  unreviewed: 'Never reviewed',
  draft: 'Draft',
  'due-soon': 'Review due soon',
  'machine-only': 'Checked automatically only',
};

export const TRUST_LABEL: Record<TrustTier, string> = {
  'human-reviewed': 'Reviewed by a person',
  'machine-confirmed': 'Checked automatically',
  unverified: 'Not reviewed',
};

export const DAY = 86_400_000;

/** The reasons a page needs someone, most urgent first. */
export function attentionOf(concept: Concept, now: number, soonDays = 30): Attention[] {
  if (concept.status === 'deprecated' || concept.status === 'other') return [];
  const out: Attention[] = [];
  if (concept.stale) out.push('overdue');
  if (concept.verifiedBeforeChange) out.push('changed');
  else if (concept.trust === 'unverified') out.push('unreviewed');
  if (concept.status === 'draft') out.push('draft');
  if (!concept.stale && concept.staleAtMs !== null && concept.staleAtMs - now <= soonDays * DAY) out.push('due-soon');
  if (concept.trust === 'machine-confirmed') out.push('machine-only');
  return out;
}

export interface Health {
  total: number;
  current: number;
  humanReviewed: number;
  machineConfirmed: number;
  unverified: number;
  stale: number;
  drafts: number;
  deprecated: number;
  /** Current pages that a person reviewed and that are not overdue. */
  trusted: number;
  /** trusted / current, 0 to 100. */
  score: number;
  problems: number;
  errors: number;
}

export function healthOf(bundle: Bundle): Health {
  const current = bundle.concepts.filter((c) => c.current);
  const count = (fn: (c: Concept) => boolean) => current.filter(fn).length;
  const trusted = count((c) => c.trust === 'human-reviewed' && !c.stale);
  return {
    total: bundle.concepts.length,
    current: current.length,
    humanReviewed: count((c) => c.trust === 'human-reviewed'),
    machineConfirmed: count((c) => c.trust === 'machine-confirmed'),
    unverified: count((c) => c.trust === 'unverified'),
    stale: count((c) => c.stale),
    drafts: count((c) => c.status === 'draft'),
    deprecated: bundle.concepts.filter((c) => c.status === 'deprecated').length,
    trusted,
    score: current.length === 0 ? 100 : Math.round((trusted / current.length) * 100),
    problems: bundle.findings.filter((f) => f.level === 'warning').length,
    errors: bundle.findings.filter((f) => f.level === 'error').length,
  };
}

// ---- findings in plain words -----------------------------------------------

const FINDING_TEXT: Record<string, string> = {
  E002: 'The page header is damaged and cannot be read.',
  E004: 'A folder listing has a header it must not have.',
  E005: 'A date in the change log is not written as YYYY-MM-DD.',
  E006: 'The change log has a header it must not have.',
  E007: 'The page header repeats the same field twice.',
  W101: 'A date is not written in a form that tools understand.',
  W102: 'The "written by" record is incomplete.',
  W103: 'A person, team or tool is not named in the expected form.',
  W104: 'A review record is incomplete, so it does not count.',
  W105: 'The status is not one of Published, Draft or Retired.',
  W106: 'A source has no link or description.',
  W107: 'Two sources share the same reference key.',
  W108: 'A statement cites a source that is not listed on the page.',
  W109: 'A usage figure does not say which period it covers.',
  W110: 'Tags are not written as a list.',
  W111: 'A calculation does not say where it runs.',
  W112: 'A calculation page has no calculation, or has it twice.',
  W113: 'A calculation input is missing its name or type.',
  W114: 'The run or check instructions of a calculation are incomplete.',
  W115: 'A link points to a page that does not exist.',
  W116: 'A reference points to a file that does not exist.',
  W117: 'A value needs quotes so tools read it as text.',
  W118: 'The change log is not in newest-first order.',
  W119: 'A reference uses an old path style.',
  W120: 'This file is not a knowledge page (it has no type).',
  W122: 'A date needs a time so reviews can be compared with edits.',
  W123: '"Replaced by" is set on a page that is not retired.',
  W125: 'The knowledge base does not declare its OKF version.',
  W126: 'A calculation page holds more than one calculation.',
};

export function plainFinding(finding: Finding): string {
  return FINDING_TEXT[finding.code] ?? finding.message;
}

// ---- describing a change ---------------------------------------------------

export interface ChangeSummary {
  /** Short sentences, most important first. */
  lines: string[];
  /** True when the change touched what the page says, not only its records. */
  textChanged: boolean;
  reviewAdded: boolean;
}

const FIELD_LABEL: Record<string, string> = {
  title: 'Title', description: 'Summary', tags: 'Tags', status: 'Status', stale_after: 'Review-by date',
  resource: 'Linked asset', sources: 'Sources', superseded_by: 'Replaced by', type: 'Kind of page',
  generated: 'Author record', verified: 'Review record',
};

const STATUS_WORD: Record<string, string> = { stable: 'Published', draft: 'Draft', deprecated: 'Retired' };

function plainValue(key: string, value: unknown): string {
  if (blank(value)) return 'empty';
  if (key === 'status') return STATUS_WORD[String(value)] ?? String(value);
  if (key === 'tags') return asTags(value).join(', ');
  if (key === 'sources') return `${asList(value).length} source${asList(value).length === 1 ? '' : 's'}`;
  return String(value);
}

export function summarizeChange(
  before: string | null, after: string | null, people: Map<string, string> = new Map(),
): ChangeSummary {
  if (before === null) return { lines: ['New page'], textChanged: true, reviewAdded: false };
  if (after === null) return { lines: ['Page removed'], textChanged: true, reviewAdded: false };
  const a = splitFrontmatter(before);
  const b = splitFrontmatter(after);
  const lines: string[] = [];
  let reviewAdded = false;
  const keys = new Set([...Object.keys(a.meta), ...Object.keys(b.meta)]);
  for (const key of keys) {
    const x = a.meta[key];
    const y = b.meta[key];
    if (JSON.stringify(x ?? null) === JSON.stringify(y ?? null)) continue;
    if (key === 'verified') {
      const added = asList(y).slice(asList(x).length).filter(isRecord);
      if (added.length > 0) {
        reviewAdded = true;
        for (const event of added) lines.unshift(`Marked as reviewed by ${describeActor(String(event.by), people).name}`);
        continue;
      }
    }
    if (key === 'generated') {
      const by = isRecord(y) && !blank(y.by) ? describeActor(String(y.by), people).name : 'someone';
      lines.push(`Recorded as rewritten by ${by} (earlier reviews no longer count)`);
      continue;
    }
    const label = FIELD_LABEL[key] ?? key;
    if (blank(x)) lines.push(`${label} added: ${plainValue(key, y)}`);
    else if (blank(y)) lines.push(`${label} removed`);
    else lines.push(`${label} changed from "${plainValue(key, x)}" to "${plainValue(key, y)}"`);
  }
  const textChanged = a.body.replace(/\r\n/g, '\n') !== b.body.replace(/\r\n/g, '\n');
  if (textChanged) lines.unshift('Text edited');
  if (lines.length === 0) lines.push('Formatting only');
  return { lines, textChanged, reviewAdded };
}

export interface DiffPart {
  text: string;
  kind: 'same' | 'added' | 'removed';
}

export function wordDiff(before: string, after: string): DiffPart[] {
  return diffWordsWithSpace(before, after).map((part) => ({
    text: part.value,
    kind: part.added ? 'added' : part.removed ? 'removed' : 'same',
  }));
}

// ---- upkeep of index.md and log.md (sections 8 and 9) ----------------------

const ENTRY_RE = /^(\s*[*-]\s+)\[([^\]]*)\]\(([^)\s]+)\)(?:\s+-\s+(.*))?$/;

/**
 * Bring the index.md of one directory in step with its concepts: add an entry
 * for each concept that has none, refresh the title and description of the
 * entries that exist, and drop the entries of concepts that are gone. Lines
 * that are not concept entries stay as they are.
 */
export function syncIndex(existing: string | undefined, dir: string, concepts: Concept[], removed: string[]): string | null {
  const own = concepts.filter((c) => dirname(c.path) === dir);
  const entry = (c: Concept) => `* [${c.title}](${basename(c.path).replace(/ /g, '%20')})${c.description ? ` - ${c.description}` : ''}`;
  if (existing === undefined) {
    if (own.length === 0) return null;
    const heading = dir ? basename(dir).replace(/[-_]/g, ' ').replace(/^./, (ch) => ch.toUpperCase()) : 'Index';
    return `# ${heading}\n\n${own.map(entry).join('\n')}\n`;
  }
  const byFile = new Map(own.map((c) => [basename(c.path), c]));
  const gone = new Set(removed.filter((p) => dirname(p) === dir).map((p) => basename(p)));
  const listed = new Set<string>();
  const lines = existing.replace(/\r\n/g, '\n').split('\n');
  const out: string[] = [];
  let lastEntry = -1;
  for (const line of lines) {
    const match = ENTRY_RE.exec(line);
    if (!match) {
      out.push(line);
      continue;
    }
    const target = decodeURIComponent(match[3]);
    if (gone.has(target)) continue;
    const concept = byFile.get(target);
    if (concept) {
      listed.add(target);
      out.push(`${match[1]}[${concept.title}](${match[3]})${concept.description ? ` - ${concept.description}` : match[4] ? ` - ${match[4]}` : ''}`);
    } else {
      out.push(line);
    }
    lastEntry = out.length - 1;
  }
  const missing = own.filter((c) => !listed.has(basename(c.path))).map(entry);
  if (missing.length > 0) {
    if (lastEntry === -1) {
      while (out.length > 0 && out[out.length - 1].trim() === '') out.pop();
      out.push('', ...missing, '');
    } else {
      out.splice(lastEntry + 1, 0, ...missing);
    }
  }
  const next = out.join('\n');
  return next === existing.replace(/\r\n/g, '\n') ? null : next;
}

/** Add entries under today's heading of log.md, newest date first. */
export function addLogEntries(existing: string | undefined, date: string, entries: string[]): string {
  const bullets = entries.map((e) => `* ${e}`);
  if (existing === undefined || existing.trim() === '') {
    return `# Bundle history\n\n## ${date}\n\n${bullets.join('\n')}\n`;
  }
  const lines = existing.replace(/\r\n/g, '\n').split('\n');
  const first = lines.findIndex((l) => l.startsWith('## '));
  if (first !== -1 && lines[first].slice(3).trim() === date) {
    let at = first + 1;
    while (at < lines.length && lines[at].trim() === '') at++;
    lines.splice(at, 0, ...bullets);
    return lines.join('\n');
  }
  const at = first === -1 ? lines.length : first;
  const block = [`## ${date}`, '', ...bullets, ''];
  if (first === -1 && lines[lines.length - 1]?.trim() !== '') block.unshift('');
  lines.splice(at, 0, ...block);
  return lines.join('\n');
}

// ---- shared vocabulary across domains --------------------------------------

export interface VocabularyEntry {
  domainId: string;
  concept: Concept;
}

export interface VocabularyGroup {
  term: string;
  entries: VocabularyEntry[];
  /** The definition that OKF's precedence rules prefer (okf-consume, step 5). */
  preferred: VocabularyEntry;
  /** True when the domains do not give the same one-line definition. */
  conflict: boolean;
}

const normalizeTerm = (title: string) => title.toLowerCase().replace(/\(.*?\)/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

/** Terms that more than one domain defines. */
export function sharedVocabulary(domains: { id: string; bundle: Bundle }[]): VocabularyGroup[] {
  const groups = new Map<string, VocabularyEntry[]>();
  for (const domain of domains) {
    for (const concept of domain.bundle.concepts) {
      if (concept.status === 'deprecated') continue;
      const key = normalizeTerm(concept.title);
      if (!key) continue;
      groups.set(key, [...(groups.get(key) ?? []), { domainId: domain.id, concept }]);
    }
  }
  const out: VocabularyGroup[] = [];
  for (const entries of groups.values()) {
    if (new Set(entries.map((e) => e.domainId)).size < 2) continue;
    const ranked = [...entries].sort((a, b) => compareAuthority(a.concept, b.concept));
    const descriptions = new Set(entries.map((e) => (e.concept.description ?? '').trim().toLowerCase()));
    out.push({ term: ranked[0].concept.title, entries: ranked, preferred: ranked[0], conflict: descriptions.size > 1 });
  }
  return out.sort((a, b) => Number(b.conflict) - Number(a.conflict) || a.term.localeCompare(b.term));
}

// ---- search ----------------------------------------------------------------

export function searchScore(concept: Concept, words: string[]): number {
  if (words.length === 0) return 1;
  const title = concept.title.toLowerCase();
  const meta = `${concept.description ?? ''} ${concept.tags.join(' ')} ${concept.type}`.toLowerCase();
  const body = concept.body.toLowerCase();
  let score = 0;
  for (const word of words) {
    let s = 0;
    if (title.includes(word)) s += title.startsWith(word) ? 12 : 8;
    if (meta.includes(word)) s += 4;
    if (body.includes(word)) s += 1;
    if (s === 0) return 0;
    score += s;
  }
  return score;
}

export function slugify(text: string): string {
  return text.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'page';
}
