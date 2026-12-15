// The boundary between the Studio and the machine it runs on.
//
// The UI and the OKF engine only know this interface. The desktop executable
// implements it over HTTP with a Go process that owns the files, Git and the
// credentials. The artifact preview implements it in memory with sample data.

import type { BundleFile } from '../okf/model';

export interface Profile {
  name: string;
  email: string;
  /** Recorded as human:<actorId> in reviews. The person states it; it is never guessed. */
  actorId: string;
}

export interface DomainInfo {
  id: string;
  name: string;
  /** The GitHub organization that owns the domain. */
  org: string;
  repo: string;
  /** Web address of the repository, used to recognise links between domains. */
  webUrl: string;
  branch: string;
  owner?: string;
  /** Where the bundle sits inside the repository; empty for the root. */
  bundlePath?: string;
  /**
   * functional: the business knowledge of a domain, in a repository of its own.
   * technical: the knowledge of one service, kept beside its code.
   */
  kind?: BundleKind;
}

export type BundleKind = 'functional' | 'technical';

export interface Snapshot {
  files: BundleFile[];
  /** Paths of files that are not Markdown. */
  assets: string[];
  head: string;
  branch: string;
}

export interface Change {
  path: string;
  kind: 'added' | 'modified' | 'deleted';
  before: string | null;
  after: string | null;
}

export interface Commit {
  id: string;
  author: string;
  email: string;
  date: string;
  message: string;
}

export interface PublishRequest {
  message: string;
  /** direct: straight to the shared branch. proposal: a branch for others to approve. */
  mode: 'direct' | 'proposal';
  paths: string[];
}

export interface PublishResult {
  commit: string;
  branch: string;
  mode: 'direct' | 'proposal';
  /** Where to open the review request, for a proposal. */
  reviewUrl?: string;
}

export interface SyncResult {
  /** Number of files that changed on the shared branch. */
  updated: number;
  /** Pages changed both here and by someone else; the local text was kept. */
  conflicts: string[];
}

export interface Candidate {
  org: string;
  repo: string;
  repoUrl: string;
  description?: string;
  kind?: BundleKind;
  added: boolean;
}

export interface Session {
  hostKind: 'desktop' | 'demo';
  version: string;
  profile: Profile | null;
  /** Known people: actor id -> display name. */
  people: Record<string, string>;
  instanceUrl?: string;
}

export interface Host {
  session(): Promise<Session>;
  saveProfile(profile: Profile): Promise<void>;
  domains(): Promise<DomainInfo[]>;
  addDomain(request: { repoUrl: string; name?: string; token?: string }): Promise<DomainInfo>;
  removeDomain(id: string): Promise<void>;
  /** Records whether a bundle is business knowledge or the knowledge of a service. */
  setDomainKind(id: string, kind: BundleKind): Promise<void>;
  discover(request: { instanceUrl: string; token?: string }): Promise<Candidate[]>;
  createDemo(): Promise<void>;
  snapshot(id: string): Promise<Snapshot>;
  writeFile(id: string, path: string, content: string): Promise<void>;
  deleteFile(id: string, path: string): Promise<void>;
  revert(id: string, paths: string[]): Promise<void>;
  changes(id: string): Promise<Change[]>;
  sync(id: string): Promise<SyncResult>;
  publish(id: string, request: PublishRequest): Promise<PublishResult>;
  history(id: string, path?: string): Promise<Commit[]>;
  openExternal(url: string): void;
}
