// In-memory host for the artifact preview. It serves the sample domains from
// sample/domains and imitates Git: a base version per file, local changes on
// top, and a publish step that moves the changes into the history.

import catalog from '../../../sample/catalog.json';
import type { BundleKind, Candidate, Change, Commit, DomainInfo, Host, Profile, PublishRequest, PublishResult, Session, Snapshot, SyncResult } from './types';

const raw = import.meta.glob('../../../sample/domains/**/*', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

interface DemoDomain {
  info: DomainInfo;
  base: Map<string, string>;
  work: Map<string, string>;
  assets: string[];
  commits: Commit[];
}

function seed(): Map<string, DemoDomain> {
  const domains = new Map<string, DemoDomain>();
  for (const d of catalog.domains) {
    domains.set(d.id, {
      info: { ...d, kind: ('kind' in d ? d.kind : 'functional') as BundleKind, webUrl: `${catalog.instance}/${d.org}/${d.repo}` },
      base: new Map(), work: new Map(), assets: [],
      commits: catalog.history.filter((h) => h.domain === d.id).map((h, i) => ({
        id: `${d.id.slice(0, 3)}${(0xa1c0 + i * 977).toString(16)}0f`, author: h.author, email: h.email, date: h.date, message: h.message,
      })),
    });
  }
  for (const [key, content] of Object.entries(raw)) {
    const match = /sample\/domains\/([^/]+)\/(.+)$/.exec(key);
    const domain = match && domains.get(match[1]);
    if (!match || !domain) continue;
    const text = content.replace(/\r\n/g, '\n');
    if (match[2].endsWith('.md')) {
      domain.base.set(match[2], text);
      domain.work.set(match[2], text);
    } else {
      domain.assets.push(match[2]);
    }
  }
  return domains;
}

export function createDemoHost(): Host {
  const domains = seed();
  let profile: Profile | null = { name: 'Claire Martin', email: 'claire.martin@acme.example', actorId: 'claire.martin@acme.example' };
  const get = (id: string) => {
    const domain = domains.get(id);
    if (!domain) throw new Error(`Unknown domain: ${id}`);
    return domain;
  };
  const pause = <T,>(value: T, ms = 120) => new Promise<T>((resolve) => setTimeout(() => resolve(value), ms));

  const changesOf = (domain: DemoDomain): Change[] => {
    const out: Change[] = [];
    for (const [path, after] of domain.work) {
      const before = domain.base.get(path);
      if (before === undefined) out.push({ path, kind: 'added', before: null, after });
      else if (before !== after) out.push({ path, kind: 'modified', before, after });
    }
    for (const [path, before] of domain.base) {
      if (!domain.work.has(path)) out.push({ path, kind: 'deleted', before, after: null });
    }
    return out.sort((a, b) => a.path.localeCompare(b.path));
  };

  return {
    async session(): Promise<Session> {
      return pause({
        hostKind: 'demo', version: '0.2.0', profile, instanceUrl: catalog.instance,
        people: Object.fromEntries(catalog.people.map((p) => [p.id, p.name])),
      }, 0);
    },
    async saveProfile(next) { profile = next; },
    async domains() { return [...domains.values()].map((d) => d.info); },
    async addDomain() { throw new Error('The preview runs on sample data. Use the desktop app to connect your own repositories.'); },
    async removeDomain(id) { domains.delete(id); },
    async setDomainKind(id, kind) { get(id).info = { ...get(id).info, kind }; },
    async discover(): Promise<Candidate[]> {
      return pause(catalog.domains.map((d) => ({
        org: d.org, repo: d.repo, repoUrl: `${catalog.instance}/${d.org}/${d.repo}.git`,
        description: 'kind' in d ? `Knowledge of the ${d.name} service, in .okf` : `${d.name} knowledge base`,
        kind: ('kind' in d ? d.kind : 'functional') as BundleKind, added: domains.has(d.id),
      })), 500);
    },
    async createDemo() { /* The preview is the demo. */ },
    async snapshot(id): Promise<Snapshot> {
      const domain = get(id);
      return pause({
        files: [...domain.work].map(([path, content]) => ({ path, content })),
        assets: domain.assets, head: domain.commits[0]?.id ?? '', branch: domain.info.branch,
      }, 0);
    },
    async writeFile(id, path, content) { get(id).work.set(path, content.replace(/\r\n/g, '\n')); },
    async deleteFile(id, path) { get(id).work.delete(path); },
    async revert(id, paths) {
      const domain = get(id);
      for (const path of paths) {
        const before = domain.base.get(path);
        if (before === undefined) domain.work.delete(path);
        else domain.work.set(path, before);
      }
    },
    async changes(id) { return changesOf(get(id)); },
    async sync(): Promise<SyncResult> { return pause({ updated: 0, conflicts: [] }, 600); },
    async publish(id, request: PublishRequest): Promise<PublishResult> {
      const domain = get(id);
      const commit = Math.random().toString(16).slice(2, 9);
      for (const path of request.paths) {
        const after = domain.work.get(path);
        if (after === undefined) domain.base.delete(path);
        else domain.base.set(path, after);
      }
      domain.commits.unshift({
        id: commit, author: profile?.name ?? 'You', email: profile?.email ?? '', date: new Date().toISOString(),
        message: request.mode === 'proposal' ? `${request.message} (sent for review)` : request.message,
      });
      const branch = request.mode === 'proposal' ? `studio/${(profile?.name ?? 'you').toLowerCase().replace(/\W+/g, '-')}/${commit}` : domain.info.branch;
      return pause({
        commit, branch, mode: request.mode,
        reviewUrl: request.mode === 'proposal' ? `${domain.info.webUrl}/compare/${domain.info.branch}...${branch}?expand=1` : undefined,
      }, 700);
    },
    async history(id, path): Promise<Commit[]> {
      const domain = get(id);
      if (!path) return domain.commits;
      const touched = new Set(catalog.history.filter((h) => h.domain === id && (h.paths.length === 0 || h.paths.includes(path))).map((h) => h.message));
      return domain.commits.filter((c) => touched.has(c.message) || !catalog.history.some((h) => h.message === c.message));
    },
    openExternal() { /* Links open through plain anchors in the preview. */ },
  };
}
