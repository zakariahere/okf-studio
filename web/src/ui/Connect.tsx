// Who you are, and which domains this Studio follows.

import { Boxes, Building2, Check, FolderGit2, KeyRound, Plus, Radar, Sparkles, Trash2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import type { BundleKind, Candidate } from '../host/types';
import { Empty, Field } from './parts';
import { groupByOrg, isTechnical, useStudio } from './store';

export function Connect() {
  const studio = useStudio();
  const demo = studio.session.hostKind === 'demo';
  const [name, setName] = useState(studio.session.profile?.name ?? '');
  const [email, setEmail] = useState(studio.session.profile?.email ?? '');
  const [instance, setInstance] = useState(studio.session.instanceUrl ?? 'https://github.com');
  const [token, setToken] = useState('');
  const [repoUrl, setRepoUrl] = useState('');
  const [candidates, setCandidates] = useState<Candidate[] | null>(null);
  const [working, setWorking] = useState(false);

  const run = async (fn: () => Promise<void>) => {
    setWorking(true);
    try { await fn(); } catch (err) { studio.toast(err instanceof Error ? err.message : String(err), 'error'); } finally { setWorking(false); }
  };
  const saveProfile = (event: FormEvent) => {
    event.preventDefault();
    void studio.saveProfile(name.trim(), email.trim()).then(() => studio.toast('Profile saved.'));
  };
  const add = (url: string) => run(async () => {
    await studio.host.addDomain({ repoUrl: url, token: token || undefined });
    await studio.reload();
    setCandidates((list) => list?.map((c) => (c.repoUrl === url ? { ...c, added: true } : c)) ?? null);
    studio.toast('Domain connected.');
  });

  return (
    <div className="page">
      <div className="head"><div>
        <div className="eyebrow">Setup</div>
        <h1 className="title">Domains and profile</h1>
        <p className="lede">Each domain keeps its knowledge base in a repository of its own organization. Connect the ones you work with; the Studio downloads them and keeps them in step.</p>
      </div></div>

      <div className="cols even">
        <form className="card" onSubmit={saveProfile}>
          <span className="label">Your profile</span>
          <Field label="Your name"><input id="profile-name" type="text" required value={name} onChange={(e) => setName(e.target.value)} /></Field>
          <Field label="Work email" hint="Your reviews are recorded under this address, and your changes are signed with it."><input id="profile-email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
          <div className="row"><button className="btn primary" type="submit"><Check size={16} />Save profile</button></div>
        </form>

        <div className="card">
          <span className="label">Connected ({studio.domains.length})</span>
          {studio.domains.length === 0 && <Empty title="None yet">Find them on your GitHub below, or try the sample.</Empty>}
          {groupByOrg(studio.domains).flatMap((g) => [...g.functional, ...g.services]).map((d) => (
            <div className="row" key={d.info.id} style={{ justifyContent: 'space-between', paddingLeft: isTechnical(d) ? 22 : 0 }}>
              <span className="row grow">{isTechnical(d) ? <Boxes size={15} className="muted" /> : <Building2 size={16} className="muted" />}<span><b>{d.info.name}</b><br /><span className="mono small muted">{d.info.org}/{d.info.repo} · {d.info.branch}</span></span></span>
              <select className="kind-select" aria-label={`What ${d.info.name} holds`} title="Business knowledge counts in the review figures. Technical knowledge is kept by developers beside the code." value={d.info.kind ?? 'functional'} onChange={(e) => void studio.setKind(d.info.id, e.target.value as BundleKind)}>
                <option value="functional">Business knowledge</option>
                <option value="technical">Technical, beside the code</option>
              </select>
              <button className="icon-btn danger" aria-label={`Disconnect ${d.info.name}`} title="Disconnect (the repository itself is not touched)" onClick={() => void studio.host.removeDomain(d.info.id).then(() => studio.reload())}><Trash2 size={16} /></button>
            </div>
          ))}
          {!demo && <div className="row"><button className="btn" disabled={working} onClick={() => void run(async () => { await studio.host.createDemo(); await studio.reload(); studio.toast('Sample domains created on this computer.'); })}><Sparkles size={15} />Create the sample domains</button></div>}
        </div>
      </div>

      <div className="card">
        <div className="card-head"><span className="label">Find domains on your GitHub</span></div>
        <p style={{ margin: 0 }} className="muted">The Studio lists the organizations you belong to. In each it looks for the knowledge base of the domain, and for services that keep their own knowledge beside their code, in <span className="mono">.okf</span>.</p>
        <div className="form-grid">
          <Field label="GitHub address" hint="github.com, or the address of your company's GitHub Enterprise."><input id="connect-instance" type="url" value={instance} onChange={(e) => setInstance(e.target.value)} /></Field>
          <Field label="Access token" hint={demo ? 'Not needed in the preview.' : 'Stored in the Windows Credential Manager of this computer, never in a file.'}><input id="connect-token" type="password" autoComplete="off" disabled={demo} value={token} onChange={(e) => setToken(e.target.value)} placeholder={demo ? 'Preview: sample organizations' : 'Paste a token with read and write access to the repositories'} /></Field>
        </div>
        <div className="row"><button className="btn primary" disabled={working} onClick={() => void run(async () => setCandidates(await studio.host.discover({ instanceUrl: instance, token: token || undefined })))}><Radar size={16} />Look for knowledge bases</button></div>
        {candidates && (
          <div className="queue" style={{ margin: '0 -20px -18px', borderTop: '1px solid var(--border-faint)' }}>
            {candidates.length === 0 && <Empty title="No knowledge base found">Ask the owner of the domain for the address of its repository and add it below.</Empty>}
            {candidates.map((c) => (
              <div className="queue-item" key={c.repoUrl} style={{ cursor: 'default' }}>
                {c.kind === 'technical' ? <Boxes size={18} className="muted" /> : <FolderGit2 size={18} className="muted" />}
                <span className="grow"><b>{c.org}/{c.repo}</b><span>{c.description ?? c.repoUrl}</span></span>
                <span className="badge outline">{c.kind === 'technical' ? 'Service' : 'Business knowledge'}</span>
                {c.added ? <span className="badge ok"><Check size={13} />Connected</span> : <button className="btn sm" disabled={working || demo} onClick={() => void add(c.repoUrl)}><Plus size={14} />Connect</button>}
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="card">
        <span className="label">Or add one by its address</span>
        <div className="row">
          <input className="input" id="connect-repo" style={{ flex: 1, minWidth: 260 }} placeholder="https://github.example.com/billing/knowledge.git" value={repoUrl} onChange={(e) => setRepoUrl(e.target.value)} />
          <button className="btn" disabled={working || !repoUrl.trim()} onClick={() => void add(repoUrl.trim())}><KeyRound size={15} />Connect</button>
        </div>
      </div>
    </div>
  );
}
