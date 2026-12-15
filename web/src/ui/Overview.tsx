// The screens that summarise: all domains at once, one domain, the list of
// pages of a domain, and search across domains.

import { AlarmClock, ArrowRight, Boxes, Building2, CircleAlert, GitCompareArrows, Scale, Search, ShieldCheck } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { Commit } from '../host/types';
import { ATTENTION_LABEL, attentionOf, healthOf, plainFinding, searchScore, sharedVocabulary, type Attention } from '../okf/insight';
import type { Concept } from '../okf/model';
import { dirname } from '../okf/util';
import { Badges, Empty, HealthBar, Legend, ScoreRing, attentionText, attentionTone, trustView } from './parts';
import { formatDate, isTechnical, useStudio, type DomainState } from './store';
import { useEffect } from 'react';

const URGENT: Attention[] = ['overdue', 'changed', 'unreviewed', 'due-soon'];

function urgency(concept: Concept, now: number): number {
  const reasons = attentionOf(concept, now);
  const index = URGENT.findIndex((r) => reasons.includes(r));
  return index === -1 ? 99 : index;
}

function QueueRow({ domain, concept, showDomain }: { domain: DomainState; concept: Concept; showDomain?: boolean }) {
  const { go, now } = useStudio();
  return (
    <button className="queue-item" onClick={() => go({ view: 'page', domainId: domain.info.id, path: concept.path })}>
      <span className={`stripe ${attentionTone(concept, now)}`} />
      <span className="grow">
        <b>{concept.title}</b>
        <span>{showDomain ? `${domain.info.name} · ` : ''}{concept.type} · {attentionText(concept, now) || 'Up to date'}</span>
      </span>
      <Badges concept={concept} />
      <ArrowRight size={16} className="muted" />
    </button>
  );
}

export function Federation() {
  const { domains, go, now, actorName } = useStudio();
  // The figures answer a business question, so they count business knowledge
  // only. The knowledge of services is listed apart: tools keep it, not people.
  const ready = domains.filter((d) => d.bundle && !isTechnical(d));
  const services = domains.filter((d) => d.bundle && isTechnical(d));
  const servicesOf = (org: string) => services.filter((s) => s.info.org.toLowerCase() === org.toLowerCase());
  const rows = ready.map((d) => ({ domain: d, health: healthOf(d.bundle!) }));
  const total = rows.reduce((acc, r) => ({
    pages: acc.pages + r.health.current, trusted: acc.trusted + r.health.trusted,
    stale: acc.stale + r.health.stale, unverified: acc.unverified + r.health.unverified,
  }), { pages: 0, trusted: 0, stale: 0, unverified: 0 });
  const pending = domains.reduce((n, d) => n + d.changes.length, 0);
  const vocabulary = useMemo(() => sharedVocabulary(ready.map((d) => ({ id: d.info.id, bundle: d.bundle! }))), [domains]);
  const queue = ready
    .flatMap((d) => d.bundle!.concepts.map((c) => ({ domain: d, concept: c, rank: urgency(c, now) })))
    .filter((item) => item.rank < 99)
    .sort((a, b) => a.rank - b.rank || (a.concept.staleAtMs ?? Infinity) - (b.concept.staleAtMs ?? Infinity))
    .slice(0, 7);
  const score = total.pages === 0 ? 100 : Math.round((total.trusted / total.pages) * 100);

  if (domains.length === 0) {
    return (
      <div className="page">
        <div className="card"><Empty title="No knowledge base connected yet">Connect the repositories of your domains to see them here.</Empty>
          <div className="row" style={{ justifyContent: 'center' }}><button className="btn primary" onClick={() => go({ view: 'connect' })}>Connect domains</button></div>
        </div>
      </div>
    );
  }

  return (
    <div className="page">
      <div className="head">
        <div>
          <div className="eyebrow">All domains</div>
          <h1 className="title">How far can you trust what is written down?</h1>
          <p className="lede">Each domain keeps its knowledge in its own organization. This is the state of all of them together: who reviewed what, what is overdue, and where two domains disagree.{services.length > 0 && ' The figures count business knowledge; the knowledge that services keep beside their code is listed below.'}</p>
        </div>
        <ScoreRing score={score} size={92} />
      </div>

      <div className="stats">
        <div className="stat"><span className="n">{rows.length}</span><span className="k">Domains</span></div>
        <div className="stat"><span className="n">{total.pages}</span><span className="k">Current pages</span></div>
        <div className="stat"><span className="n sig">{score}%</span><span className="k">Reviewed and in date</span></div>
        <div className="stat"><span className={`n ${total.stale ? 'bad' : ''}`}>{total.stale}</span><span className="k">Review overdue</span></div>
        <div className="stat"><span className={`n ${total.unverified ? 'warn' : ''}`}>{total.unverified}</span><span className="k">Not reviewed</span></div>
        <div className="stat"><span className="n">{pending}</span><span className="k">Changes to publish</span></div>
      </div>

      <div className="card flush">
        <div className="card-head"><h2 className="section">Domains</h2><Legend /></div>
        <div className="scroll-x">
          <table className="list">
            <thead><tr><th>Domain</th><th>Owner</th><th>Trust</th><th>Trusted</th><th>Overdue</th><th>Not reviewed</th><th>Drafts</th><th>Problems</th><th>Unpublished</th><th>Services</th></tr></thead>
            <tbody>
              {rows.map(({ domain, health }) => (
                <tr key={domain.info.id} className="click" onClick={() => go({ view: 'domain', domainId: domain.info.id })}>
                  <td><span className="name">{domain.info.name}</span><span className="desc mono">{domain.info.org}/{domain.info.repo}</span></td>
                  <td className="small">{domain.info.owner ? actorName(domain.info.owner) : ''}</td>
                  <td><HealthBar health={health} /></td>
                  <td className="num">{health.score}%</td>
                  <td className="num">{health.stale || ''}</td>
                  <td className="num">{health.unverified || ''}</td>
                  <td className="num">{health.drafts || ''}</td>
                  <td className="num">{health.problems + health.errors || ''}</td>
                  <td className="num">{domain.changes.length || ''}</td>
                  <td className="num">{servicesOf(domain.info.org).length || ''}</td>
                </tr>
              ))}
              {domains.filter((d) => !d.bundle).map((d) => (
                <tr key={d.info.id}><td><span className="name">{d.info.name}</span></td><td colSpan={9} className="small" style={{ color: 'var(--danger)' }}>{d.error}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {services.length > 0 && (
        <div className="card flush">
          <div className="card-head"><h2 className="section">Kept beside the code</h2><span className="small muted">Developers and their tools maintain these. They are here to read and to link to.</span></div>
          <div className="scroll-x">
            <table className="list">
              <thead><tr><th>Service</th><th>Domain</th><th>Pages</th><th>Checked automatically</th><th>Reviewed by a person</th><th>Not checked</th><th>Problems</th><th>Unpublished</th></tr></thead>
              <tbody>
                {services.map((service) => {
                  const health = healthOf(service.bundle!);
                  const parent = ready.find((d) => d.info.org.toLowerCase() === service.info.org.toLowerCase());
                  return (
                    <tr key={service.info.id} className="click" onClick={() => go({ view: 'domain', domainId: service.info.id })}>
                      <td><span className="name"><Boxes size={14} className="muted" style={{ verticalAlign: '-2px', marginRight: 6 }} />{service.info.name}</span><span className="desc mono">{service.info.org}/{service.info.repo}{service.info.bundlePath ? ` · ${service.info.bundlePath}/` : ''}</span></td>
                      <td className="small">{parent?.info.name ?? service.info.org}</td>
                      <td className="num">{health.current}</td>
                      <td className="num">{health.machineConfirmed || ''}</td>
                      <td className="num">{health.humanReviewed || ''}</td>
                      <td className="num">{health.unverified || ''}</td>
                      <td className="num">{health.problems + health.errors || ''}</td>
                      <td className="num">{service.changes.length || ''}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="cols even">
        <div className="card flush">
          <div className="card-head"><h2 className="section">Needs someone, across domains</h2></div>
          <div className="queue">
            {queue.length === 0 ? <Empty title="Nothing is waiting">Every current page is reviewed and in date.</Empty>
              : queue.map((item) => <QueueRow key={`${item.domain.info.id}/${item.concept.path}`} domain={item.domain} concept={item.concept} showDomain />)}
          </div>
        </div>

        <div className="card">
          <div className="card-head">
            <h2 className="section">Same term, more than one domain</h2>
            <span className="badge outline"><Scale size={13} />{vocabulary.filter((v) => v.conflict).length} disagree</span>
          </div>
          {vocabulary.length === 0 && <Empty title="No overlap">No term is defined by two domains.</Empty>}
          {vocabulary.map((group) => (
            <div key={group.term} className="stack" style={{ gap: 8 }}>
              <div className="row"><b>{group.term}</b>{group.conflict
                ? <span className="badge warn"><GitCompareArrows size={13} />Definitions differ</span>
                : <span className="badge ok">Same definition</span>}</div>
              <div className="vocab">
                {group.entries.map((entry) => {
                  const domain = domains.find((d) => d.info.id === entry.domainId)!;
                  const win = entry === group.preferred;
                  return (
                    <button key={entry.domainId + entry.concept.path} className={`vocab-def ${win ? 'win' : ''}`} onClick={() => go({ view: 'page', domainId: entry.domainId, path: entry.concept.path })}>
                      <span className="row" style={{ justifyContent: 'space-between' }}><span className="label">{domain.info.name}</span>{win && <span className="badge ok"><ShieldCheck size={13} />Prefer this one</span>}</span>
                      <p>{entry.concept.description ?? 'No summary.'}</p>
                      <Badges concept={entry.concept} />
                    </button>
                  );
                })}
              </div>
              {group.conflict && (
                <p className="small muted" style={{ margin: 0 }}>
                  {group.preferred.concept.title} from {domains.find((d) => d.info.id === group.preferred.domainId)?.info.name} is preferred: {trustView(group.preferred.concept, actorName).headline}{group.preferred.concept.stale ? '' : ', and its review is in date'}. OKF ranks a current page first, then a person's review, then freshness.
                </p>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function DomainHome({ domainId }: { domainId: string }) {
  const { domain, domains, go, now, host, actorName } = useStudio();
  const state = domain(domainId);
  const [commits, setCommits] = useState<Commit[]>([]);
  useEffect(() => {
    let live = true;
    host.history(domainId).then((list) => { if (live) setCommits(list.slice(0, 6)); }).catch(() => undefined);
    return () => { live = false; };
  }, [host, domainId, state?.bundle]);
  if (!state) return <div className="page"><Empty title="Unknown domain" /></div>;
  if (!state.bundle) return <div className="page"><div className="note danger"><CircleAlert size={16} />{state.error}</div></div>;
  const bundle = state.bundle;
  const health = healthOf(bundle);
  const technical = isTechnical(state);
  const sameOrg = domains.filter((d) => d.info.id !== domainId && d.info.org.toLowerCase() === state.info.org.toLowerCase());
  const parent = sameOrg.find((d) => !isTechnical(d));
  const siblings = sameOrg.filter(isTechnical);
  const queue = bundle.concepts.map((c) => ({ concept: c, rank: urgency(c, now) })).filter((i) => i.rank < 99)
    .sort((a, b) => a.rank - b.rank || (a.concept.staleAtMs ?? Infinity) - (b.concept.staleAtMs ?? Infinity));
  const problems = bundle.findings.filter((f) => f.level !== 'info');
  const count = (reason: Attention) => bundle.concepts.filter((c) => attentionOf(c, now).includes(reason)).length;

  return (
    <div className="page">
      <div className="head">
        <div>
          <div className="eyebrow"><button onClick={() => go({ view: 'federation' })}>All domains</button><span>/</span><span>{state.info.org}/{state.info.repo}</span></div>
          <h1 className="title">{bundle.root.title ?? state.info.name}</h1>
          {bundle.root.description && <p className="lede">{bundle.root.description}</p>}
          <div className="row small muted">
            <Building2 size={14} />Organization <b className="mono">{state.info.org}</b>
            {state.info.owner && <><span>·</span>Owned by {actorName(state.info.owner)}</>}
            {bundle.root.okfVersion && <><span>·</span><span className="mono">OKF {bundle.root.okfVersion}</span></>}
          </div>
          {technical && (
            <div className="note" style={{ marginTop: 12 }}><Boxes size={16} />
              <span>Technical knowledge, kept beside the code of this service{state.info.bundlePath ? <> in <span className="mono">{state.info.bundlePath}/</span></> : ''}. Developers and their tools maintain it, so it does not count in the review figures of {parent ? <button className="linklike" onClick={() => go({ view: 'domain', domainId: parent.info.id })}>{parent.info.name}</button> : 'the domain'}.</span>
            </div>
          )}
          {!technical && siblings.length > 0 && (
            <div className="row small" style={{ marginTop: 10, flexWrap: 'wrap' }}>
              <span className="muted">Services of this domain</span>
              {siblings.map((s) => <button key={s.info.id} className="badge outline" onClick={() => go({ view: 'domain', domainId: s.info.id })}><Boxes size={13} />{s.info.name}</button>)}
            </div>
          )}
        </div>
        <div className="row"><ScoreRing score={health.score} size={84} /></div>
      </div>

      <div className="stats">
        <button className="stat" onClick={() => go({ view: 'browse', domainId })}><span className="n">{health.current}</span><span className="k">Current pages</span></button>
        <button className="stat" onClick={() => go({ view: 'browse', domainId, trust: 'human-reviewed' })}><span className="n sig">{health.humanReviewed}</span><span className="k">Reviewed by a person</span></button>
        <button className="stat" onClick={() => go({ view: 'browse', domainId, attention: 'overdue' })}><span className={`n ${health.stale ? 'bad' : ''}`}>{health.stale}</span><span className="k">Review overdue</span></button>
        <button className="stat" onClick={() => go({ view: 'browse', domainId, attention: 'changed' })}><span className={`n ${count('changed') ? 'warn' : ''}`}>{count('changed')}</span><span className="k">Changed since review</span></button>
        <button className="stat" onClick={() => go({ view: 'browse', domainId, attention: 'unreviewed' })}><span className={`n ${count('unreviewed') ? 'warn' : ''}`}>{count('unreviewed')}</span><span className="k">Never reviewed</span></button>
        <button className="stat" onClick={() => go({ view: 'changes', domainId })}><span className="n">{state.changes.length}</span><span className="k">Changes to publish</span></button>
      </div>

      <div className="cols">
        <div className="stack" style={{ gap: 22 }}>
          <div className="card flush">
            <div className="card-head"><h2 className="section">Your review queue</h2><span className="muted small">{queue.length} page{queue.length === 1 ? '' : 's'}</span></div>
            <div className="queue">
              {queue.length === 0 ? <Empty title="Nothing is waiting">Every current page is reviewed and in date.</Empty>
                : queue.map((item) => <QueueRow key={item.concept.path} domain={state} concept={item.concept} />)}
            </div>
          </div>

          {problems.length > 0 && (
            <div className="card flush">
              <div className="card-head"><h2 className="section">Things to fix</h2><span className="muted small">{problems.length} found by the OKF check</span></div>
              <div className="queue">
                {problems.map((finding, i) => {
                  const concept = bundle.byPath.get(finding.path);
                  return (
                    <button key={i} className="queue-item" disabled={!concept} onClick={() => concept && go({ view: 'page', domainId, path: concept.path })}>
                      <span className={`stripe ${finding.level === 'error' ? 'danger' : 'warn'}`} />
                      <span className="grow"><b>{plainFinding(finding)}</b><span>{concept?.title ?? finding.path}{finding.line ? ` · line ${finding.line}` : ''} · <span className="mono">{finding.code}</span></span></span>
                      {concept && <ArrowRight size={16} className="muted" />}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <div className="side">
          <div className="card">
            <span className="label">Trust</span>
            <HealthBar health={health} />
            <dl className="kv">
              <dt>Reviewed by a person</dt><dd>{health.humanReviewed}</dd>
              <dt>Checked automatically</dt><dd>{health.machineConfirmed}</dd>
              <dt>Not reviewed</dt><dd>{health.unverified}</dd>
              <dt>Drafts</dt><dd>{health.drafts}</dd>
              <dt>Retired</dt><dd>{health.deprecated}</dd>
            </dl>
            <p className="small muted" style={{ margin: 0 }}>The score counts current pages that a person reviewed and whose review date has not passed.</p>
          </div>
          <div className="card">
            <span className="label">Recent activity</span>
            {commits.length === 0 ? <span className="muted small">No history yet.</span> : (
              <div className="timeline">{commits.map((c) => <div key={c.id}><b>{c.message}</b><small>{c.author} · {formatDate(c.date)}</small></div>)}</div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export function Browse({ domainId, attention, trust }: { domainId: string; attention?: string; trust?: string }) {
  const { domain, go, now } = useStudio();
  const state = domain(domainId);
  const [query, setQuery] = useState('');
  const [type, setType] = useState('');
  const [need, setNeed] = useState(attention ?? '');
  const [tier, setTier] = useState(trust ?? '');
  const [folder, setFolder] = useState('');
  useEffect(() => { setNeed(attention ?? ''); setTier(trust ?? ''); }, [attention, trust]);
  if (!state?.bundle) return <div className="page"><Empty title="This domain is not available" /></div>;
  const bundle = state.bundle;
  const types = [...new Set(bundle.concepts.map((c) => c.type))].sort();
  const folders = [...new Set(bundle.concepts.map((c) => dirname(c.path)))].sort();
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const rows = bundle.concepts
    .map((c) => ({ concept: c, score: searchScore(c, words) }))
    .filter(({ concept: c, score }) => score > 0
      && (!type || c.type === type) && (!folder || dirname(c.path) === folder)
      && (!tier || c.trust === tier)
      && (!need || (need === 'retired' ? c.status === 'deprecated' : attentionOf(c, now).includes(need as Attention))))
    .sort((a, b) => (words.length ? b.score - a.score : 0) || a.concept.title.localeCompare(b.concept.title));

  return (
    <div className="page">
      <div className="head">
        <div>
          <div className="eyebrow"><button onClick={() => go({ view: 'domain', domainId })}>{state.info.name}</button><span>/</span><span>Pages</span></div>
          <h1 className="title">All pages</h1>
        </div>
      </div>
      <div className="filters">
        <input id="browse-filter" placeholder="Filter by word" value={query} onChange={(e) => setQuery(e.target.value)} />
        <select id="browse-folder" value={folder} onChange={(e) => setFolder(e.target.value)} aria-label="Folder"><option value="">Every folder</option>{folders.map((f) => <option key={f} value={f}>{f || '(top level)'}</option>)}</select>
        <select id="browse-type" value={type} onChange={(e) => setType(e.target.value)} aria-label="Kind"><option value="">Every kind</option>{types.map((t) => <option key={t}>{t}</option>)}</select>
        <select id="browse-trust" value={tier} onChange={(e) => setTier(e.target.value)} aria-label="Trust">
          <option value="">Any trust</option><option value="human-reviewed">Reviewed by a person</option><option value="machine-confirmed">Checked automatically</option><option value="unverified">Not reviewed</option>
        </select>
        <select id="browse-need" value={need} onChange={(e) => setNeed(e.target.value)} aria-label="Needs">
          <option value="">Any state</option>{(Object.keys(ATTENTION_LABEL) as Attention[]).map((a) => <option key={a} value={a}>{ATTENTION_LABEL[a]}</option>)}<option value="retired">Retired</option>
        </select>
        <span className="muted small">{rows.length} of {bundle.concepts.length}</span>
      </div>
      <div className="card flush">
        <div className="scroll-x">
          <table className="list">
            <thead><tr><th>Page</th><th>Kind</th><th>State</th><th>Last review</th><th>Review by</th></tr></thead>
            <tbody>
              {rows.map(({ concept: c }) => (
                <tr key={c.path} className="click" onClick={() => go({ view: 'page', domainId, path: c.path })}>
                  <td><span className="name">{c.title}</span><span className="desc">{c.description}</span></td>
                  <td><span className="tag">{c.type}</span></td>
                  <td><Badges concept={c} /></td>
                  <td className="small">{c.lastReview ? formatDate(c.lastReview.at) : <span className="muted">never</span>}</td>
                  <td className="small">{c.staleAfter ? <span style={c.stale ? { color: 'var(--danger)' } : undefined}>{c.stale && <AlarmClock size={13} style={{ verticalAlign: -2, marginRight: 4 }} />}{formatDate(c.staleAfter)}</span> : <span className="muted">not set</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {rows.length === 0 && <Empty title="No page matches">Clear a filter to see more.</Empty>}
      </div>
    </div>
  );
}

export function SearchResults({ query }: { query: string }) {
  const { domains, go } = useStudio();
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const hits = domains.flatMap((d) => (d.bundle?.concepts ?? []).map((c) => ({ domain: d, concept: c, score: searchScore(c, words) })))
    .filter((h) => words.length > 0 && h.score > 0).sort((a, b) => b.score - a.score).slice(0, 40);
  return (
    <div className="page">
      <div className="head"><div>
        <div className="eyebrow"><Search size={13} />Search in every domain</div>
        <h1 className="title">{hits.length} result{hits.length === 1 ? '' : 's'} for "{query}"</h1>
      </div></div>
      <div className="card flush">
        <div className="queue">
          {hits.length === 0 ? <Empty title="Nothing found">Try a shorter word, or the name of a metric or policy.</Empty> : hits.map((h) => (
            <button key={h.domain.info.id + h.concept.path} className="queue-item" onClick={() => go({ view: 'page', domainId: h.domain.info.id, path: h.concept.path })}>
              <span className="grow"><b>{h.concept.title}</b><span>{h.domain.info.name} · {h.concept.type}{h.concept.description ? ` · ${h.concept.description}` : ''}</span></span>
              <Badges concept={h.concept} />
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
