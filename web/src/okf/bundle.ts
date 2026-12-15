// Reads a set of files as an OKF v0.3 bundle and checks it.
//
// The checks are a port of the reference validator (okf-generate/scripts/
// validate.py) and keep its codes, so a finding here means the same thing as
// in CI. The trust and freshness rules follow okf-consume/scripts/scan.py.

import { splitFrontmatter, type SplitResult } from './frontmatter';
import {
  KNOWN_KEYS, STATUSES,
  type BodyLink, type Bundle, type BundleFile, type Computation, type Concept, type Finding,
  type FindingLevel, type Lifecycle, type RootMeta, type Source, type TrustTier, type VerifiedEvent,
} from './model';
import {
  ACTOR_RE, DATE_RE, SPDX_RE, asList, asTags, basename, blank, buildPathIndex, compareTuples,
  computationFences, footnoteDefinition, footnoteLabels, isRecord, linkTargets, parseTimestamp,
  proseLines, resolvePath, versionTuple, type PathIndex,
} from './util';

export interface BuildOptions {
  /** Paths of files that are not Markdown, for link resolution. */
  assets?: string[];
  now?: Date;
}

class Checker {
  findings: Finding[] = [];
  constructor(readonly index: PathIndex, readonly rootFallback: boolean, readonly now: number) {}

  add(path: string, line: number | null, level: FindingLevel, code: string, message: string): void {
    this.findings.push({ path, line, level, code, message });
  }
  error(path: string, line: number | null, code: string, message: string) { this.add(path, line, 'error', code, message); }
  warn(path: string, line: number | null, code: string, message: string) { this.add(path, line, 'warning', code, message); }
  info(path: string, line: number | null, code: string, message: string) { this.add(path, line, 'info', code, message); }

  /** Report the two conformance failures that any frontmatter block can have. */
  frontmatter(path: string, split: SplitResult): void {
    if (split.state === 'duplicate') {
      this.error(path, split.duplicateLine ?? 1, 'E007', `frontmatter repeats the key '${split.duplicateKey}'; keys must be unique (section 4)`);
    } else if (split.state === 'invalid' || split.state === 'unclosed') {
      this.error(path, 1, 'E002', `frontmatter does not parse as a YAML mapping: ${split.message} (section 4)`);
    }
  }

  actor(path: string, field: string, value: unknown): void {
    if (typeof value !== 'string' || !ACTOR_RE.test(value)) {
      this.warn(path, 1, 'W103', `${field} is an actor: <producer>/<version> or <scheme>:<id>, such as human:<id> (section 7); found ${show(value)}`);
    }
  }

  timestamp(path: string, field: string, value: unknown): number | null {
    const ms = parseTimestamp(value);
    if (ms === null) {
      this.warn(path, 1, 'W101', `${field} is an RFC 3339 date-time with an offset, such as 2026-06-30T14:00:00Z, or a date such as 2026-06-30 (section 5); found ${show(value)}`);
    }
    return ms;
  }

  pathField(path: string, field: string, value: unknown): void {
    if (typeof value !== 'string') return;
    const resolved = resolvePath(this.index, path, value, true, this.rootFallback);
    if (resolved.kind === 'missing') {
      this.warn(path, 1, 'W116', `${field} '${value}' does not resolve to a file in the bundle (section 6.2)`);
    } else if (resolved.kind === 'fallback') {
      this.warn(path, 1, 'W119', `${field} '${value}' resolves only from the bundle root, through the v0.2 fallback; write it as /${value} (section 6.2)`);
    }
  }

  window(path: string, field: string, value: unknown): void {
    if (!isRecord(value) || blank(value.from) || blank(value.to)) {
      this.warn(path, 1, 'W101', `${field} is a { from, to } mapping of timestamps (section 5.1)`);
      return;
    }
    this.timestamp(path, `${field}.from`, value.from);
    this.timestamp(path, `${field}.to`, value.to);
  }
}

function show(value: unknown): string {
  return typeof value === 'string' ? `'${value}'` : JSON.stringify(value) ?? String(value);
}

function typeName(value: unknown): string {
  if (Array.isArray(value)) return 'list';
  if (value === null) return 'NoneType';
  return { number: 'float', boolean: 'bool', object: 'dict' }[typeof value as 'number' | 'boolean' | 'object'] ?? typeof value;
}

export function buildBundle(files: BundleFile[], options: BuildOptions = {}): Bundle {
  const now = (options.now ?? new Date()).getTime();
  // Section 3.2: dot-paths are not part of the bundle.
  const visible = files.filter((f) => !f.path.split('/').some((part) => part.startsWith('.')));
  const markdown = visible.filter((f) => f.path.endsWith('.md')).sort((a, b) => (a.path < b.path ? -1 : 1));
  const allPaths = [...visible.map((f) => f.path), ...(options.assets ?? [])];
  const index = buildPathIndex(allPaths);
  const fileMap = new Map(visible.map((f) => [f.path, f.content]));

  // Root metadata decides the path fallback of section 6.2.
  const rootText = fileMap.get('index.md');
  const rootSplit = rootText === undefined ? null : splitFrontmatter(rootText);
  const rawVersion = rootSplit?.state === 'ok' ? rootSplit.meta.okf_version : undefined;
  const declared = blank(rawVersion) ? null : versionTuple(rawVersion);
  const rootFallback = declared === null || compareTuples(declared, [0, 2]) <= 0;
  const checker = new Checker(index, rootFallback, now);

  const root: RootMeta = {};
  if (rootSplit?.state === 'ok') {
    const m = rootSplit.meta;
    if (!blank(m.okf_version)) root.okfVersion = String(m.okf_version);
    if (typeof m.title === 'string') root.title = m.title;
    if (typeof m.description === 'string') root.description = m.description;
    if (typeof m.license === 'string') root.license = m.license;
  }
  if (rootText === undefined) {
    checker.warn('.', null, 'W125', 'add a bundle-root index.md with okf_version: "0.3" (section 8.1)');
  }

  const concepts: Concept[] = [];
  const nonConcepts: string[] = [];
  for (const file of markdown) {
    const name = basename(file.path);
    if (name === 'index.md') checkIndex(checker, file, index, rootFallback);
    else if (name === 'log.md') checkLog(checker, file);
    else {
      const concept = readConcept(checker, file, index, rootFallback, now);
      if (concept) concepts.push(concept);
      else nonConcepts.push(file.path);
    }
  }

  const byPath = new Map(concepts.map((c) => [c.path, c]));
  const backlinks = new Map<string, string[]>();
  for (const concept of concepts) {
    for (const link of concept.links) {
      if (link.kind !== 'concept' || !link.path || link.path === concept.path) continue;
      const list = backlinks.get(link.path) ?? [];
      if (!list.includes(concept.path)) list.push(concept.path);
      backlinks.set(link.path, list);
    }
    // A link target counts as a concept only when the bundle read it as one.
    for (const link of concept.links) {
      if (link.kind === 'concept' && link.path && !byPath.has(link.path)) link.kind = 'asset';
    }
  }

  return {
    root, concepts, byPath, paths: index.files, backlinks,
    findings: checker.findings, nonConcepts, files: fileMap, filesChecked: markdown.length,
  };
}

function checkIndex(checker: Checker, file: BundleFile, index: PathIndex, rootFallback: boolean): void {
  const split = splitFrontmatter(file.content);
  if (file.path !== 'index.md') {
    if (split.state !== 'absent') {
      checker.error(file.path, 1, 'E004', 'an index.md below the bundle root has no frontmatter (section 8)');
    }
    return;
  }
  checker.frontmatter(file.path, split);
  if (split.state === 'absent') {
    checker.warn(file.path, 1, 'W125', 'give the root index.md frontmatter with okf_version: "0.3" (section 8.1)');
    return;
  }
  if (split.state !== 'ok') return;
  const version = split.meta.okf_version;
  if (blank(version)) {
    checker.warn(file.path, 1, 'W125', 'add okf_version: "0.3" to the root index.md (section 8.1)');
  } else if (typeof version !== 'string') {
    checker.warn(file.path, 1, 'W117', `quote okf_version as a string, for example "0.3" (section 8.1); found ${show(version)}`);
  }
  const license = split.meta.license;
  if (
    typeof license === 'string' && !SPDX_RE.test(license)
    && resolvePath(index, file.path, license, true, rootFallback).kind === 'missing'
  ) {
    checker.warn(file.path, 1, 'W116', `license '${license}' is not an SPDX expression or a file in the bundle (section 8.1)`);
  }
}

function checkLog(checker: Checker, file: BundleFile): void {
  const split = splitFrontmatter(file.content);
  if (split.state !== 'absent') checker.error(file.path, 1, 'E006', 'log.md has no frontmatter (section 9)');
  const dates: { line: number; date: string }[] = [];
  split.text.split('\n').forEach((rawLine, i) => {
    const line = rawLine.replace(/\r$/, '');
    if (!line.startsWith('## ')) return;
    const heading = line.slice(3).trim();
    if (DATE_RE.test(heading)) dates.push({ line: i + 1, date: heading });
    else checker.error(file.path, i + 1, 'E005', `a log.md date heading must be YYYY-MM-DD (section 9); found '${heading}'`);
  });
  for (let i = 1; i < dates.length; i++) {
    if (dates[i].date > dates[i - 1].date) {
      checker.warn(file.path, dates[i].line, 'W118', `log.md puts the newest date first (section 9); ${dates[i].date} follows ${dates[i - 1].date}`);
    }
  }
}

function readConcept(
  checker: Checker, file: BundleFile, index: PathIndex, rootFallback: boolean, now: number,
): Concept | null {
  const path = file.path;
  const split = splitFrontmatter(file.content);
  checker.frontmatter(path, split);
  if (split.state === 'absent') {
    checker.warn(path, 1, 'W120', 'not a concept: the file has no frontmatter (section 3.2)');
    return null;
  }
  if (split.state !== 'ok') return null;
  const meta = split.meta;
  if (typeof meta.type !== 'string' || !meta.type.trim()) {
    checker.warn(path, 1, 'W120', 'not a concept: the frontmatter has no non-empty type (section 3.2)');
    return null;
  }

  for (const key of ['type', 'title', 'description', 'status']) {
    const value = meta[key];
    if (value !== null && value !== undefined && typeof value !== 'string') {
      checker.warn(path, 1, 'W117', `quote ${key}: it parses as ${typeName(value)}, not a string (section 4)`);
    }
  }

  // tags
  const tags = meta.tags;
  if (typeof tags === 'string' && tags.trim()) {
    const hint = tags.includes(',') ? `; consumers read it as the single tag '${tags}'` : '';
    checker.warn(path, 1, 'W110', `write tags as a YAML list (sections 4.1 and 11.2)${hint}`);
  } else if (tags !== null && tags !== undefined && !Array.isArray(tags) && typeof tags !== 'string') {
    checker.warn(path, 1, 'W110', 'write tags as a YAML list of strings (section 4.1)');
  }

  // lifecycle
  const statusValue = meta.status;
  const statusRaw = blank(statusValue) ? 'stable' : String(statusValue);
  if (!blank(statusValue) && !(STATUSES as readonly unknown[]).includes(statusValue)) {
    checker.warn(path, 1, 'W105', `status is draft, stable, or deprecated; consumers treat ${show(statusValue)} as not current (section 5.4)`);
  }
  const status: Lifecycle = (STATUSES as readonly string[]).includes(statusRaw) ? (statusRaw as Lifecycle) : 'other';
  let supersededBy: string | undefined;
  let replacementPath: string | undefined;
  if (!blank(meta.superseded_by)) {
    if (statusValue !== 'deprecated') {
      checker.warn(path, 1, 'W123', 'superseded_by has a meaning only with status: deprecated (section 5.4)');
    }
    checker.pathField(path, 'superseded_by', meta.superseded_by);
    supersededBy = String(meta.superseded_by);
    const resolved = resolvePath(index, path, supersededBy, true, rootFallback);
    if (resolved.kind === 'found' || resolved.kind === 'fallback') replacementPath = resolved.path;
  }

  // generated
  let generated: Concept['generated'];
  let generatedMs: number | null = null;
  const generatedValue = meta.generated;
  if (!blank(generatedValue)) {
    if (!isRecord(generatedValue) || blank(generatedValue.by)) {
      checker.warn(path, 1, 'W102', 'generated is a mapping with a by field (section 5.2)');
    } else {
      checker.actor(path, 'generated.by', generatedValue.by);
      generated = { by: String(generatedValue.by), atMs: null };
      if (!blank(generatedValue.at)) {
        generatedMs = checker.timestamp(path, 'generated.at', generatedValue.at);
        generated.at = String(generatedValue.at);
        generated.atMs = generatedMs;
        if (generatedMs !== null && DATE_RE.test(String(generatedValue.at))) {
          checker.warn(path, 1, 'W122', 'write generated.at as a date-time, because consumers compare it with verified[].at (section 5)');
        }
      }
    }
  }
  // Section 12.1: `timestamp` is the v0.1 form of generated.at.
  const changeMs = isRecord(generatedValue) && !blank(generatedValue.at)
    ? parseTimestamp(generatedValue.at)
    : parseTimestamp(meta.timestamp);

  // verified
  const verified: VerifiedEvent[] = [];
  const validatorTimes: number[] = [];
  asList(meta.verified).forEach((event, i) => {
    const field = `verified[${i}]`;
    if (!isRecord(event) || blank(event.by) || blank(event.at)) {
      checker.warn(path, 1, 'W104', `${field} needs by and at; consumers ignore it (section 5.2)`);
      return;
    }
    checker.actor(path, `${field}.by`, event.by);
    const ms = checker.timestamp(path, `${field}.at`, event.at);
    if (ms === null) return;
    validatorTimes.push(ms);
    if (DATE_RE.test(String(event.at))) {
      checker.warn(path, 1, 'W122', `write ${field}.at as a date-time, because consumers compare it with generated.at (section 5)`);
    }
    verified.push({ by: String(event.by), at: String(event.at), atMs: ms, current: changeMs === null || ms >= changeMs });
  });
  if (validatorTimes.length > 0 && generatedMs !== null && validatorTimes.every((t) => t < generatedMs!)) {
    checker.info(path, 1, 'I204', 'no verification is current: each verified event is older than generated.at, so consumers read the concept as unverified (section 5.3)');
  }
  const currentEvents = verified.filter((e) => e.current);
  const trust: TrustTier = currentEvents.length === 0
    ? 'unverified'
    : currentEvents.some((e) => e.by.startsWith('human:')) ? 'human-reviewed' : 'machine-confirmed';
  const latest = (events: VerifiedEvent[]) => [...events].sort((a, b) => b.atMs - a.atMs)[0];
  const lastReview = latest(currentEvents.filter((e) => e.by.startsWith('human:'))) ?? latest(currentEvents);

  // sources
  const sources: Source[] = [];
  const sourceIds = new Set<string>();
  const sharedWindow = meta.usage_window;
  if (!blank(sharedWindow)) checker.window(path, 'usage_window', sharedWindow);
  asList(meta.sources).forEach((entry, i) => {
    const field = `sources[${i}]`;
    if (!isRecord(entry) || blank(entry.resource)) {
      checker.warn(path, 1, 'W106', `${field} needs a resource; consumers ignore it (section 5.1)`);
      return;
    }
    const source: Source = { resource: String(entry.resource) };
    if (!blank(entry.id)) {
      const id = String(entry.id);
      if (sourceIds.has(id)) checker.warn(path, 1, 'W107', `${field}.id '${id}' is not unique (section 5.1)`);
      sourceIds.add(id);
      source.id = id;
    }
    if (!blank(entry.title)) source.title = String(entry.title);
    if (!blank(entry.author)) {
      checker.actor(path, `${field}.author`, entry.author);
      source.author = String(entry.author);
    }
    if (!blank(entry.last_modified)) {
      checker.timestamp(path, `${field}.last_modified`, entry.last_modified);
      source.lastModified = String(entry.last_modified);
    }
    if (!blank(entry.usage_window)) checker.window(path, `${field}.usage_window`, entry.usage_window);
    if (!blank(entry.usage_count)) {
      if (blank(sharedWindow) && blank(entry.usage_window)) {
        checker.warn(path, 1, 'W109', `${field}.usage_count needs a usage_window that gives its period (section 5.1)`);
      }
      const count = Number(entry.usage_count);
      if (Number.isFinite(count)) source.usageCount = count;
      const window = !blank(entry.usage_window) ? entry.usage_window : sharedWindow;
      if (isRecord(window) && !blank(window.from) && !blank(window.to)) {
        source.usageWindow = { from: String(window.from), to: String(window.to) };
      }
    }
    // A resource with spaces is a scope descriptor, not a path (section 6).
    if (typeof entry.resource === 'string' && !/\s/.test(entry.resource)) {
      checker.pathField(path, `${field}.resource`, entry.resource);
    }
    sources.push(source);
  });

  // freshness
  let staleAtMs: number | null = null;
  let staleMalformed = false;
  let stale = false;
  let staleAfter: string | undefined;
  if (!blank(meta.stale_after)) {
    staleAfter = String(meta.stale_after);
    staleAtMs = parseTimestamp(meta.stale_after);
    if (staleAtMs === null) {
      staleMalformed = true;
      stale = true;
      checker.warn(path, 1, 'W101', `stale_after does not parse, so consumers never treat the concept as fresh (section 5.5); found ${show(meta.stale_after)}`);
    } else if (now >= staleAtMs) {
      stale = true;
      checker.info(path, 1, 'I201', `the concept is stale: stale_after ${staleAfter} has passed (section 5.5)`);
    }
  }

  if (!blank(meta.resource)) checker.pathField(path, 'resource', meta.resource);

  // body: footnotes and links
  const links: BodyLink[] = [];
  const citations: string[] = [];
  const reported = new Set<string>();
  for (const line of proseLines(split.body)) {
    const number = split.bodyLine + line.offset;
    const definition = footnoteDefinition(line.text);
    for (const label of footnoteLabels(line.text)) {
      if (!sourceIds.has(label) && !reported.has(label)) {
        reported.add(label);
        checker.warn(path, number, 'W108', `footnote [^${label}] has no sources entry with that id (section 5.1)`);
      }
      if (label !== definition && !citations.includes(label)) citations.push(label);
    }
    for (const target of linkTargets(line.text)) {
      if (target.startsWith('#')) {
        links.push({ target, kind: 'anchor', line: number });
        continue;
      }
      const resolved = resolvePath(index, path, target, false, rootFallback);
      if (resolved.kind === 'missing') {
        checker.warn(path, number, 'W115', `link target '${target}' is not in the bundle (section 6.1)`);
        links.push({ target, kind: 'missing', path: resolved.path ?? undefined, line: number });
      } else if (resolved.kind === 'external') {
        links.push({ target, kind: 'external', line: number });
      } else {
        const isConcept = resolved.path.endsWith('.md') && !['index.md', 'log.md'].includes(basename(resolved.path));
        links.push({ target, kind: isConcept ? 'concept' : 'asset', path: resolved.path, line: number });
      }
    }
  }

  // attested computation (section 10)
  let computation: Computation | undefined;
  if (meta.type === 'Attested Computation') {
    const fences = computationFences(split.body);
    if (blank(meta.runtime)) checker.warn(path, 1, 'W111', 'an Attested Computation needs runtime (section 10.2)');
    if (!blank(meta.computation)) {
      checker.pathField(path, 'computation', meta.computation);
      if (fences) checker.warn(path, 1, 'W112', 'with a computation field, do not also put a fenced block in the Computation section (section 10.3)');
    } else if (fences === 0) {
      checker.warn(path, 1, 'W112', 'no computation: no computation field and no fenced block in a Computation section, so the concept is not attestable (section 10.3)');
    } else if (fences > 1) {
      checker.warn(path, 1, 'W126', `put exactly one fenced block in the Computation section; consumers use the first of ${fences} (section 10.3)`);
    }
    const parameters = asList(meta.parameters).flatMap((entry, i) => {
      if (!isRecord(entry) || blank(entry.name) || blank(entry.type)) {
        checker.warn(path, 1, 'W113', `parameters[${i}] needs name and type (section 10.2)`);
        return [];
      }
      return [{ name: String(entry.name), type: String(entry.type), required: entry.required === true }];
    });
    computation = { parameters, fences, attestable: false };
    if (!blank(meta.runtime)) computation.runtime = String(meta.runtime);
    if (typeof meta.computation === 'string') computation.file = meta.computation;
    for (const key of ['executor', 'attester'] as const) {
      const value = meta[key];
      if (blank(value)) continue;
      if (!isRecord(value) || blank(value.resource)) {
        checker.warn(path, 1, 'W114', `${key} is a mapping with a resource field (section 10.2)`);
        continue;
      }
      if (key === 'executor') {
        if (!Array.isArray(value.receipt)) {
          checker.warn(path, 1, 'W114', 'executor.receipt lists the fields that a run returns (section 10.2)');
        }
        computation.executor = { resource: String(value.resource), receipt: asList(value.receipt).map(String) };
      } else {
        computation.attester = { resource: String(value.resource) };
      }
      checker.pathField(path, `${key}.resource`, value.resource);
    }
    if (blank(meta.attester)) {
      checker.info(path, 1, 'I205', 'without an attester, consumers cannot show values from this computation as attested (section 10.2)');
    }
    computation.attestable = Boolean(computation.runtime && computation.attester);
  }

  const extensionKeys = Object.keys(meta).filter((k) => !KNOWN_KEYS.has(k)).sort();
  const unprefixed = extensionKeys.filter((k) => !k.startsWith('x-'));
  if (unprefixed.length > 0) {
    checker.info(path, 1, 'I203', `extension keys without the x- prefix: ${unprefixed.join(', ')} (section 4.1)`);
  }

  const stem = basename(path).replace(/\.md$/, '');
  const title = typeof meta.title === 'string' && meta.title.trim()
    ? meta.title
    : !blank(meta.title) ? String(meta.title) : stem.replace(/[-_]/g, ' ').trim();

  return {
    id: path.replace(/\.md$/, ''), path, raw: split.text, meta, body: split.body, bodyLine: split.bodyLine,
    type: meta.type, title,
    description: blank(meta.description) ? undefined : String(meta.description),
    resource: blank(meta.resource) ? undefined : String(meta.resource),
    tags: asTags(meta.tags),
    sources, generated, verified, trust,
    verifiedBeforeChange: verified.length > 0 && currentEvents.length === 0,
    lastReview,
    status, statusRaw, current: status === 'stable' || status === 'draft',
    supersededBy, replacementPath,
    staleAfter, staleAtMs, staleMalformed, stale,
    computation, links, citations, extensionKeys,
  };
}

/** Section 5 of okf-consume: the first difference decides. Negative: a wins. */
export function compareAuthority(a: Concept, b: Concept): number {
  if (a.current !== b.current) return a.current ? -1 : 1;
  const tier = { 'human-reviewed': 0, 'machine-confirmed': 1, unverified: 2 } as const;
  if (tier[a.trust] !== tier[b.trust]) return tier[a.trust] - tier[b.trust];
  if (a.stale !== b.stale) return a.stale ? 1 : -1;
  return (b.generated?.atMs ?? 0) - (a.generated?.atMs ?? 0);
}
