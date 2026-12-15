// Domain model for OKF v0.3. Section numbers refer to the OKF SPEC.md.
// Everything in this folder is pure TypeScript with no DOM access, so it runs
// the same in the desktop app, in the artifact preview and in tests.

/** Section 5.3. The exact OKF terms; the UI translates them for people. */
export type TrustTier = 'human-reviewed' | 'machine-confirmed' | 'unverified';

/** Section 5.4. 'other' is any value outside the vocabulary: not current. */
export type Lifecycle = 'stable' | 'draft' | 'deprecated' | 'other';

export interface Source {
  id?: string;
  resource: string;
  title?: string;
  author?: string;
  usageCount?: number;
  usageWindow?: { from: string; to: string };
  lastModified?: string;
}

export interface VerifiedEvent {
  by: string;
  at: string;
  atMs: number;
  /** True when the event is not older than generated.at (section 5.3). */
  current: boolean;
}

export interface Parameter {
  name: string;
  type: string;
  required: boolean;
}

export interface Computation {
  runtime?: string;
  parameters: Parameter[];
  /** Path field of a file that holds the computation, when it is not in the body. */
  file?: string;
  executor?: { resource: string; receipt: string[] };
  attester?: { resource: string };
  /** Number of fenced blocks in the Computation section. */
  fences: number;
  /** A consumer may show a value as attested only with runtime and attester. */
  attestable: boolean;
}

export type LinkKind = 'concept' | 'asset' | 'external' | 'missing' | 'anchor';

export interface BodyLink {
  target: string;
  kind: LinkKind;
  /** Bundle-relative path when the target is inside the bundle. */
  path?: string;
  line: number;
}

export interface Concept {
  /** The file path without .md (section 3.2). */
  id: string;
  path: string;
  raw: string;
  meta: Record<string, unknown>;
  body: string;
  /** 1-based line number of the first body line in the file. */
  bodyLine: number;

  type: string;
  title: string;
  description?: string;
  resource?: string;
  tags: string[];

  sources: Source[];
  generated?: { by: string; at?: string; atMs: number | null };
  verified: VerifiedEvent[];
  trust: TrustTier;
  /** Events exist, but each is older than the last change in meaning. */
  verifiedBeforeChange: boolean;
  /** The most recent current event, preferring a human one. */
  lastReview?: VerifiedEvent;

  status: Lifecycle;
  statusRaw: string;
  /** Stable or draft (section 5.4). */
  current: boolean;
  supersededBy?: string;
  /** Concept path that replaces this one, when it resolves inside the bundle. */
  replacementPath?: string;

  staleAfter?: string;
  staleAtMs: number | null;
  staleMalformed: boolean;
  stale: boolean;

  computation?: Computation;
  links: BodyLink[];
  /** Footnote labels used in the body, in order of first use. */
  citations: string[];
  /** Frontmatter keys that OKF does not define. They are kept, never dropped. */
  extensionKeys: string[];
}

export type FindingLevel = 'error' | 'warning' | 'info';

export interface Finding {
  path: string;
  line: number | null;
  level: FindingLevel;
  /** Same codes as the reference validator (E0xx, W1xx, I2xx). */
  code: string;
  message: string;
}

export interface RootMeta {
  okfVersion?: string;
  title?: string;
  description?: string;
  license?: string;
}

export interface BundleFile {
  path: string;
  content: string;
}

export interface Bundle {
  root: RootMeta;
  concepts: Concept[];
  byPath: Map<string, Concept>;
  /** Every path in the bundle, concepts and assets, for link resolution. */
  paths: Set<string>;
  /** Concept path -> concept paths that link to it. */
  backlinks: Map<string, string[]>;
  findings: Finding[];
  /** Markdown files that are not concepts (W120), such as a README. */
  nonConcepts: string[];
  files: Map<string, string>;
  filesChecked: number;
}

export const STATUSES = ['draft', 'stable', 'deprecated'] as const;

export const KNOWN_KEYS = new Set([
  'type', 'title', 'description', 'resource', 'tags', 'sources', 'usage_window',
  'generated', 'verified', 'status', 'superseded_by', 'stale_after', 'runtime',
  'parameters', 'computation', 'executor', 'attester', 'timestamp',
]);
