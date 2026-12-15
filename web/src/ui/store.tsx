// Application state: the session, every connected domain with its bundle and
// pending changes, and the current screen. Screens read it through useStudio().

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { BundleKind, Change, DomainInfo, Host, PublishRequest, PublishResult, Session } from '../host/types';
import { buildBundle } from '../okf/bundle';
import { addLogEntries, describeActor, summarizeChange, syncIndex } from '../okf/insight';
import type { Bundle, Concept } from '../okf/model';
import { basename, dirname, resolvePath, buildPathIndex } from '../okf/util';

export type Route =
  | { view: 'federation' }
  | { view: 'search'; query: string }
  | { view: 'connect' }
  | { view: 'domain'; domainId: string }
  | { view: 'browse'; domainId: string; attention?: string; trust?: string }
  | { view: 'page'; domainId: string; path: string; edit?: boolean }
  | { view: 'changes'; domainId: string };

export interface DomainState {
  info: DomainInfo;
  bundle: Bundle | null;
  changes: Change[];
  error?: string;
}

/** A bundle kept beside the code of a service, as opposed to business knowledge. */
export const isTechnical = (domain: DomainState): boolean => domain.info.kind === 'technical';

/** The bundles of one organization: its business knowledge, then its services. */
export interface OrgGroup {
  org: string;
  functional: DomainState[];
  services: DomainState[];
}

export function groupByOrg(domains: DomainState[]): OrgGroup[] {
  const groups = new Map<string, OrgGroup>();
  for (const domain of domains) {
    const key = domain.info.org.toLowerCase();
    const group = groups.get(key) ?? { org: domain.info.org, functional: [], services: [] };
    (isTechnical(domain) ? group.services : group.functional).push(domain);
    groups.set(key, group);
  }
  return [...groups.values()];
}

export type LinkTarget =
  | { kind: 'page'; domainId: string; path: string }
  | { kind: 'external'; url: string }
  | { kind: 'none' };

export interface Toast {
  id: number;
  text: string;
  tone: 'ok' | 'error';
}

export interface Studio {
  host: Host;
  session: Session;
  people: Map<string, string>;
  /** The reviewer identity, as OKF records it, or null until a profile exists. */
  actor: string | null;
  domains: DomainState[];
  route: Route;
  now: number;
  toasts: Toast[];
  busy: string | null;
  go(route: Route): void;
  back(): void;
  toast(text: string, tone?: 'ok' | 'error'): void;
  domain(id: string): DomainState | undefined;
  actorName(raw: string): string;
  resolveLink(domainId: string, fromPath: string, href: string): LinkTarget;
  /** Web address of a page in another domain, for links between domains. */
  pageUrl(domainId: string, path: string): string;
  reload(): Promise<void>;
  refresh(domainId: string): Promise<void>;
  write(domainId: string, path: string, content: string): Promise<void>;
  remove(domainId: string, path: string): Promise<void>;
  revert(domainId: string, paths: string[]): Promise<void>;
  sync(domainId: string): Promise<void>;
  publish(domainId: string, request: PublishRequest, upkeep: boolean): Promise<PublishResult>;
  saveProfile(name: string, email: string): Promise<void>;
  setKind(domainId: string, kind: BundleKind): Promise<void>;
}

const Context = createContext<Studio | null>(null);

export function useStudio(): Studio {
  const studio = useContext(Context);
  if (!studio) throw new Error('useStudio outside of the provider');
  return studio;
}

const isUpkeepFile = (path: string) => ['index.md', 'log.md'].includes(basename(path));

export function StudioProvider({ host, session: initial, children }: { host: Host; session: Session; children: ReactNode }) {
  const [session, setSession] = useState(initial);
  const [domains, setDomains] = useState<DomainState[]>([]);
  const [route, setRoute] = useState<Route>({ view: 'federation' });
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [busy, setBusy] = useState<string | null>('Loading your knowledge bases');
  const history = useRef<Route[]>([]);
  const toastId = useRef(0);
  const now = useMemo(() => Date.now(), [domains]);

  const toast = useCallback((text: string, tone: 'ok' | 'error' = 'ok') => {
    const id = ++toastId.current;
    setToasts((list) => [...list, { id, text, tone }]);
    setTimeout(() => setToasts((list) => list.filter((t) => t.id !== id)), tone === 'error' ? 8000 : 4200);
  }, []);

  const load = useCallback(async (info: DomainInfo): Promise<DomainState> => {
    try {
      const [snapshot, changes] = await Promise.all([host.snapshot(info.id), host.changes(info.id)]);
      return { info, bundle: buildBundle(snapshot.files, { assets: snapshot.assets }), changes };
    } catch (err) {
      return { info, bundle: null, changes: [], error: err instanceof Error ? err.message : String(err) };
    }
  }, [host]);

  const reload = useCallback(async () => {
    setBusy('Loading your knowledge bases');
    try {
      const infos = await host.domains();
      setDomains(await Promise.all(infos.map(load)));
      setSession(await host.session());
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setBusy(null);
    }
  }, [host, load, toast]);

  useEffect(() => { void reload(); }, [reload]);

  const refresh = useCallback(async (domainId: string) => {
    const current = domains.find((d) => d.info.id === domainId);
    if (!current) return;
    const next = await load(current.info);
    setDomains((list) => list.map((d) => (d.info.id === domainId ? next : d)));
  }, [domains, load]);

  const go = useCallback((next: Route) => {
    setRoute((previous) => {
      history.current.push(previous);
      if (history.current.length > 50) history.current.shift();
      return next;
    });
    document.querySelector('.main')?.scrollTo({ top: 0 });
  }, []);

  const back = useCallback(() => {
    const previous = history.current.pop();
    setRoute(previous ?? { view: 'federation' });
  }, []);

  const people = useMemo(() => {
    const map = new Map(Object.entries(session.people).map(([id, name]) => [id.toLowerCase(), name]));
    if (session.profile) map.set(session.profile.actorId.toLowerCase(), session.profile.name);
    return map;
  }, [session]);

  const studio = useMemo<Studio>(() => {
    const domain = (id: string) => domains.find((d) => d.info.id === id);
    const guard = async <T,>(label: string, fn: () => Promise<T>): Promise<T> => {
      setBusy(label);
      try {
        return await fn();
      } catch (err) {
        toast(err instanceof Error ? err.message : String(err), 'error');
        throw err;
      } finally {
        setBusy(null);
      }
    };

    const resolveLink = (domainId: string, fromPath: string, href: string): LinkTarget => {
      if (!href || href.startsWith('#')) return { kind: 'none' };
      if (/^[a-z][a-z0-9+.-]*:/i.test(href)) {
        // A link into the repository of a connected domain opens inside the Studio.
        for (const other of domains) {
          const base = other.info.webUrl.replace(/\/$/, '');
          if (!base || !href.startsWith(`${base}/`)) continue;
          const rest = href.slice(base.length + 1).split('#')[0].split('?')[0];
          const match = /^(?:blob|tree)\/[^/]+\/(.+)$/.exec(rest);
          if (!match) continue;
          const prefix = other.info.bundlePath ? `${other.info.bundlePath.replace(/\/$/, '')}/` : '';
          let path = decodeURIComponent(match[1]);
          if (prefix && path.startsWith(prefix)) path = path.slice(prefix.length);
          if (other.bundle?.byPath.has(path)) return { kind: 'page', domainId: other.info.id, path };
        }
        return { kind: 'external', url: href };
      }
      const bundle = domain(domainId)?.bundle;
      if (!bundle) return { kind: 'none' };
      const resolved = resolvePath(buildPathIndex(bundle.paths), fromPath, href, false, false);
      if (resolved.kind === 'found' && bundle.byPath.has(resolved.path)) return { kind: 'page', domainId, path: resolved.path };
      return { kind: 'none' };
    };

    const pageUrl = (domainId: string, path: string) => {
      const info = domain(domainId)?.info;
      if (!info) return path;
      const prefix = info.bundlePath ? `${info.bundlePath.replace(/\/$/, '')}/` : '';
      return `${info.webUrl.replace(/\/$/, '')}/blob/${info.branch}/${prefix}${path.replace(/ /g, '%20')}`;
    };

    /** Keep log.md and the folder listings in step with what is being published. */
    const upkeepFiles = async (domainId: string, paths: string[]): Promise<string[]> => {
      const state = domain(domainId);
      if (!state?.bundle) return [];
      const bundle = state.bundle;
      const touched = state.changes.filter((c) => paths.includes(c.path) && c.path.endsWith('.md') && !isUpkeepFile(c.path));
      if (touched.length === 0) return [];
      const written: string[] = [];
      const entries = touched.map((change) => {
        const concept: Concept | undefined = bundle.byPath.get(change.path);
        const link = concept ? `[${concept.title}](${change.path.replace(/ /g, '%20')})` : `\`${change.path}\``;
        if (change.kind === 'added') return `**Creation**: Added ${link}.`;
        if (change.kind === 'deleted') return `**Removal**: Removed \`${change.path}\`.`;
        const summary = summarizeChange(change.before, change.after, people);
        if (summary.reviewAdded && !summary.textChanged) {
          return `**Verification**: ${session.profile?.name ?? 'A reviewer'} reviewed ${link}.`;
        }
        return `**Update**: Changed ${link}.`;
      });
      const today = new Date().toISOString().slice(0, 10);
      await host.writeFile(domainId, 'log.md', addLogEntries(bundle.files.get('log.md'), today, entries));
      written.push('log.md');
      const removed = touched.filter((c) => c.kind === 'deleted').map((c) => c.path);
      for (const dir of new Set(touched.map((c) => dirname(c.path)))) {
        if (dir === '') continue;
        const indexPath = `${dir}/index.md`;
        const next = syncIndex(bundle.files.get(indexPath), dir, bundle.concepts, removed);
        if (next !== null) {
          await host.writeFile(domainId, indexPath, next);
          written.push(indexPath);
        }
      }
      return written;
    };

    return {
      host, session, people, domains, route, now, toasts, busy,
      actor: session.profile ? `human:${session.profile.actorId}` : null,
      go, back, toast, domain, resolveLink, pageUrl, reload, refresh,
      actorName: (raw) => describeActor(raw, people).name,
      write: async (domainId, path, content) => {
        await guard('Saving', () => host.writeFile(domainId, path, content));
        await refresh(domainId);
      },
      remove: async (domainId, path) => {
        await guard('Removing', () => host.deleteFile(domainId, path));
        await refresh(domainId);
      },
      revert: async (domainId, paths) => {
        await guard('Discarding', () => host.revert(domainId, paths));
        await refresh(domainId);
      },
      sync: async (domainId) => {
        const result = await guard('Getting the latest version', () => host.sync(domainId));
        await refresh(domainId);
        if (result.conflicts.length > 0) {
          toast(`${result.conflicts.length} page(s) were also changed by someone else. Your text was kept; compare before you publish.`, 'error');
        } else {
          toast(result.updated === 0 ? 'You already have the latest version.' : `Updated ${result.updated} file(s) from the shared version.`);
        }
      },
      publish: async (domainId, request, upkeep) => {
        const result = await guard(request.mode === 'proposal' ? 'Sending for review' : 'Publishing', async () => {
          const extra = upkeep ? await upkeepFiles(domainId, request.paths) : [];
          return host.publish(domainId, { ...request, paths: [...new Set([...request.paths, ...extra])] });
        });
        await refresh(domainId);
        return result;
      },
      setKind: async (domainId, kind) => {
        await guard('Saving', () => host.setDomainKind(domainId, kind));
        await reload();
      },
      saveProfile: async (name, email) => {
        await guard('Saving your profile', () => host.saveProfile({ name, email, actorId: email.trim().toLowerCase() }));
        setSession(await host.session());
      },
    };
  }, [host, session, people, domains, route, now, toasts, busy, go, back, toast, reload, refresh]);

  return <Context.Provider value={studio}>{children}</Context.Provider>;
}

export const formatDate = (value: string | number | undefined | null): string => {
  if (value === undefined || value === null || value === '') return '';
  const date = new Date(typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T00:00:00Z` : value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
};

export const relativeDays = (ms: number, now: number): string => {
  const days = Math.round((ms - now) / 86_400_000);
  if (days === 0) return 'today';
  const abs = Math.abs(days);
  const span = abs >= 60 ? `${Math.round(abs / 30)} months` : abs === 1 ? '1 day' : `${abs} days`;
  return days < 0 ? `${span} ago` : `in ${span}`;
};
