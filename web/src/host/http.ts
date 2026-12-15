// Host for the desktop executable: a Go process on 127.0.0.1 owns the files,
// Git and the credentials. The session cookie is set by the executable when it
// opens the window, so no other page on the machine can call this API.

import type { Candidate, Change, Commit, DomainInfo, Host, Profile, PublishRequest, PublishResult, Session, Snapshot, SyncResult } from './types';

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  const response = await fetch(`./api${path}`, {
    method,
    headers: body === undefined ? { 'X-OKF-Studio': '1' } : { 'Content-Type': 'application/json', 'X-OKF-Studio': '1' },
    body: body === undefined ? undefined : JSON.stringify(body),
    credentials: 'same-origin',
  });
  if (!response.ok) {
    let message = `${response.status} ${response.statusText}`;
    try {
      const data = await response.json();
      if (data?.error) message = String(data.error);
    } catch { /* The body was not JSON; keep the status text. */ }
    throw new Error(message);
  }
  return response.status === 204 ? (undefined as T) : ((await response.json()) as T);
}

const d = (id: string) => `/domains/${encodeURIComponent(id)}`;

export function createHttpHost(): Host {
  // When the app runs in a browser tab instead of its own window, the Go
  // process stops once this heartbeat has been silent for a while.
  window.setInterval(() => { void call<unknown>('GET', '/ping').catch(() => undefined); }, 20_000);
  return {
    session: () => call<Session>('GET', '/session'),
    saveProfile: (profile: Profile) => call<void>('PUT', '/profile', profile),
    domains: () => call<DomainInfo[]>('GET', '/domains'),
    addDomain: (request) => call<DomainInfo>('POST', '/domains', request),
    removeDomain: (id) => call<void>('DELETE', d(id)),
    setDomainKind: (id, kind) => call<void>('PUT', d(id), { kind }),
    discover: (request) => call<Candidate[]>('POST', '/discover', request),
    createDemo: () => call<void>('POST', '/demo'),
    snapshot: (id) => call<Snapshot>('GET', `${d(id)}/snapshot`),
    writeFile: (id, path, content) => call<void>('PUT', `${d(id)}/file`, { path, content }),
    deleteFile: (id, path) => call<void>('POST', `${d(id)}/delete`, { path }),
    revert: (id, paths) => call<void>('POST', `${d(id)}/revert`, { paths }),
    changes: (id) => call<Change[]>('GET', `${d(id)}/changes`),
    sync: (id) => call<SyncResult>('POST', `${d(id)}/sync`),
    publish: (id, request: PublishRequest) => call<PublishResult>('POST', `${d(id)}/publish`, request),
    history: (id, path) => call<Commit[]>('GET', `${d(id)}/history${path ? `?path=${encodeURIComponent(path)}` : ''}`),
    openExternal: (url) => { void call<void>('POST', '/open', { url }); },
  };
}
