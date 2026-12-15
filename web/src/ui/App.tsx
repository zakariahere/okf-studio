import { Boxes, Building2, ChevronDown, ChevronRight, FilePlus2, FileText, LayoutGrid, LoaderCircle, Moon, PenLine, Search, Settings2, Sun } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { healthOf, slugify } from '../okf/insight';
import { emitKey } from '../okf/frontmatter';
import { dirname } from '../okf/util';
import { Changes } from './Changes';
import { ConceptPage } from './ConceptPage';
import { Connect } from './Connect';
import { Browse, DomainHome, Federation, SearchResults } from './Overview';
import { Field, Mark, Modal, Signature, Toasts } from './parts';
import { groupByOrg, isTechnical, useStudio, type DomainState } from './store';

function Screen() {
  const { route } = useStudio();
  switch (route.view) {
    case 'federation': return <Federation />;
    case 'search': return <SearchResults query={route.query} />;
    case 'connect': return <Connect />;
    case 'domain': return <DomainHome domainId={route.domainId} />;
    case 'browse': return <Browse domainId={route.domainId} attention={route.attention} trust={route.trust} />;
    case 'page': return <ConceptPage domainId={route.domainId} path={route.path} edit={route.edit} />;
    case 'changes': return <Changes domainId={route.domainId} />;
  }
}

export function App() {
  const studio = useStudio();
  const { route, domains, go, session, busy } = studio;
  const [query, setQuery] = useState('');
  const [creating, setCreating] = useState<string | null>(null);
  const [theme, setTheme] = useState<'light' | 'dark' | null>(null);
  const activeDomain = 'domainId' in route ? route.domainId : null;
  // Services stay folded under their domain until someone asks for them.
  const [openOrgs, setOpenOrgs] = useState<Set<string>>(new Set());
  const toggleOrg = (org: string) => setOpenOrgs((set) => { const next = new Set(set); if (!next.delete(org)) next.add(org); return next; });

  const railItem = (d: DomainState) => {
    const health = d.bundle ? healthOf(d.bundle) : null;
    const open = activeDomain === d.info.id;
    const service = isTechnical(d);
    return (
      <div key={d.info.id}>
        <button className={`rail-item ${service ? 'service' : ''} ${open && route.view === 'domain' ? 'active' : ''}`} onClick={() => go({ view: 'domain', domainId: d.info.id })}>
          {service ? <Boxes size={15} /> : <Building2 size={17} />}
          <span className="grow">{d.info.name}<span className="org">{d.info.org}/{d.info.repo}</span></span>
          {d.changes.length > 0 ? <span className="count" title="Unpublished changes">{d.changes.length}</span> : health && !service && <span className="score">{health.score}%</span>}
        </button>
        {open && (
          <div className="rail-sub">
            <button className={`rail-item ${route.view === 'browse' || route.view === 'page' ? 'active' : ''}`} onClick={() => go({ view: 'browse', domainId: d.info.id })}><FileText size={15} /><span className="grow">Pages</span></button>
            <button className={`rail-item ${route.view === 'changes' ? 'active' : ''}`} onClick={() => go({ view: 'changes', domainId: d.info.id })}><PenLine size={15} /><span className="grow">Changes</span>{d.changes.length > 0 && <span className="count">{d.changes.length}</span>}</button>
            <button className="rail-item" onClick={() => setCreating(d.info.id)}><FilePlus2 size={15} /><span className="grow">New page</span></button>
          </div>
        )}
      </div>
    );
  };

  useEffect(() => {
    if (theme) document.documentElement.dataset.theme = theme;
  }, [theme]);
  const dark = theme ? theme === 'dark' : document.documentElement.dataset.theme === 'dark'
    || (document.documentElement.dataset.theme !== 'light' && window.matchMedia('(prefers-color-scheme: dark)').matches);

  const onSearch = (event: FormEvent) => {
    event.preventDefault();
    if (query.trim()) go({ view: 'search', query: query.trim() });
  };
  const initials = (session.profile?.name ?? '?').split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();

  return (
    <div className="app">
      <nav className="rail" aria-label="Main">
        <Signature />
        <div className="rail-brand"><Mark size={30} /><div><b>OKF Studio</b><small>{session.hostKind === 'demo' ? 'Preview · sample data' : `v${session.version}`}</small></div></div>
        <div className="rail-group">
          <button className={`rail-item ${route.view === 'federation' ? 'active' : ''}`} onClick={() => go({ view: 'federation' })}><LayoutGrid size={17} /><span className="grow">All domains</span></button>
        </div>
        <div className="rail-group">
          <div className="rail-label">Domains</div>
          {groupByOrg(domains).map((group) => {
            const pending = group.services.reduce((n, d) => n + d.changes.length, 0);
            const shown = group.functional.length === 0 || openOrgs.has(group.org) || group.services.some((d) => d.info.id === activeDomain);
            return (
              <div key={group.org} className="rail-org">
                {group.functional.length === 0 && <div className="rail-orgname">{group.org}</div>}
                {group.functional.map(railItem)}
                {group.services.length > 0 && group.functional.length > 0 && (
                  <button className="rail-item fold" aria-expanded={shown} onClick={() => toggleOrg(group.org)}>
                    {shown ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                    <span className="grow">{group.services.length} {group.services.length === 1 ? 'service' : 'services'}</span>
                    {pending > 0 && !shown && <span className="count" title="Unpublished changes">{pending}</span>}
                  </button>
                )}
                {shown && group.services.length > 0 && <div className="rail-services">{group.services.map(railItem)}</div>}
              </div>
            );
          })}
        </div>
        <div className="rail-foot">
          <button className={`rail-item ${route.view === 'connect' ? 'active' : ''}`} onClick={() => go({ view: 'connect' })}><Settings2 size={17} /><span className="grow">Domains and profile</span></button>
          <div className="rail-user"><span className="avatar">{initials}</span><span>{session.profile?.name ?? 'No profile yet'}<small>{session.profile?.email ?? 'Set it up to review pages'}</small></span></div>
        </div>
      </nav>

      <div className="main">
        <div className="topbar">
          <form className="search" onSubmit={onSearch} role="search">
            <Search size={16} />
            <input id="global-search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search every domain: a metric, a policy, a word" aria-label="Search every domain" />
          </form>
          <span className="spacer" />
          <button className="btn ghost sm" onClick={() => setTheme(dark ? 'light' : 'dark')} aria-label={dark ? 'Use the light theme' : 'Use the dark theme'}>{dark ? <Sun size={16} /> : <Moon size={16} />}</button>
        </div>
        <Screen />
      </div>

      {busy && <div className="busy"><LoaderCircle size={15} className="spin" />{busy}</div>}
      {creating && <NewPage domainId={creating} onClose={() => setCreating(null)} />}
      <Toasts />
    </div>
  );
}

const TEMPLATES: Record<string, string> = {
  Metric: '# Definition\n\nWhat this figure measures, and the rules that define it.\n',
  Policy: '# Rule\n\nState the rule in one or two sentences.\n\n# Details\n\n1. First point.\n',
  Playbook: '# Trigger\n\nThe event that starts this procedure.\n\n# Steps\n\n1. First step.\n2. Second step.\n',
  'Glossary Term': 'What the term means, in one or two sentences.\n',
};

function NewPage({ domainId, onClose }: { domainId: string; onClose(): void }) {
  const studio = useStudio();
  const bundle = studio.domain(domainId)?.bundle;
  const folders = [...new Set((bundle?.concepts ?? []).map((c) => dirname(c.path)).filter(Boolean))].sort();
  const types = [...new Set([...(bundle?.concepts ?? []).map((c) => c.type), ...Object.keys(TEMPLATES)])].filter((t) => t !== 'Attested Computation').sort();
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [type, setType] = useState(types.includes('Policy') ? 'Policy' : types[0] ?? 'Reference');
  const [folder, setFolder] = useState(folders[0] ?? '');
  // "__new" means the person types a kind or a folder the domain does not use yet.
  const NEW = '__new';
  const [newType, setNewType] = useState('');
  const [newFolder, setNewFolder] = useState('');
  const kind = type === NEW ? newType.trim() : type;
  const dir = folder === NEW ? newFolder.split('/').map((part) => slugify(part)).filter(Boolean).join('/') : folder;
  const path = `${dir ? `${dir}/` : ''}${slugify(title)}.md`;
  const exists = bundle?.paths.has(path) ?? false;
  const ready = Boolean(title.trim()) && !exists && Boolean(kind) && (folder !== NEW || Boolean(dir));

  const create = async (event: FormEvent) => {
    event.preventDefault();
    if (!ready) return;
    const meta: [string, unknown][] = [['type', kind], ['title', title.trim()]];
    if (description.trim()) meta.push(['description', description.trim()]);
    meta.push(['status', 'draft']);
    if (studio.actor) meta.push(['generated', { by: studio.actor, at: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z') }]);
    const content = `---\n${meta.map(([k, v]) => emitKey(k, v)).join('\n')}\n---\n\n${TEMPLATES[kind] ?? 'Write what this page is about.\n'}`;
    await studio.write(domainId, path, content);
    onClose();
    studio.go({ view: 'page', domainId, path, edit: true });
  };

  return (
    <Modal title="New page" onClose={onClose}>
      <form className="stack" onSubmit={(e) => void create(e)}>
        <Field label="Title"><input id="new-title" type="text" autoFocus required value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Late payment fee" /></Field>
        <Field label="Summary" hint="One sentence."><input id="new-description" type="text" value={description} onChange={(e) => setDescription(e.target.value)} /></Field>
        <div className="form-grid">
          <Field label="Kind of page"><select id="new-type" value={type} onChange={(e) => setType(e.target.value)}>{types.map((t) => <option key={t}>{t}</option>)}<option value={NEW}>New kind…</option></select>{type === NEW && <input id="new-type-name" type="text" autoFocus required value={newType} onChange={(e) => setNewType(e.target.value)} placeholder="Control, Dataset, Decision" aria-label="Name of the new kind" style={{ marginTop: 8 }} />}</Field>
          <Field label="Folder"><select id="new-folder" value={folder} onChange={(e) => setFolder(e.target.value)}>{folders.map((f) => <option key={f}>{f}</option>)}<option value="">(top level)</option><option value={NEW}>New folder…</option></select>{folder === NEW && <input id="new-folder-name" type="text" autoFocus required value={newFolder} onChange={(e) => setNewFolder(e.target.value)} placeholder="decisions" aria-label="Name of the new folder" style={{ marginTop: 8 }} />}</Field>
        </div>
        <p className="small muted" style={{ margin: 0 }}>{exists ? 'A page with this name already exists in that folder.' : <>It starts as a draft, saved as <span className="mono">{path}</span>.</>}</p>
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button type="button" className="btn ghost" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn primary" disabled={!ready}>Create the draft</button>
        </div>
      </form>
    </Modal>
  );
}
