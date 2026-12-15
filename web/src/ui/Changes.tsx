// Unpublished changes of one domain, in plain words, and the two ways to
// share them: straight to the shared version, or as a proposal to approve.

import { Check, ChevronDown, ChevronRight, ExternalLink, GitPullRequestArrow, RefreshCw, Send, Undo2, Upload } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { PublishResult } from '../host/types';
import { summarizeChange, wordDiff } from '../okf/insight';
import { splitFrontmatter } from '../okf/frontmatter';
import { basename } from '../okf/util';
import { Empty, Field } from './parts';
import { useStudio } from './store';

export function Changes({ domainId }: { domainId: string }) {
  const studio = useStudio();
  const state = studio.domain(domainId);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [excluded, setExcluded] = useState<Set<string>>(new Set());
  const [mode, setMode] = useState<'proposal' | 'direct'>('proposal');
  const [message, setMessage] = useState('');
  const [upkeep, setUpkeep] = useState(true);
  const [result, setResult] = useState<PublishResult | null>(null);

  const changes = state?.changes ?? [];
  const items = useMemo(() => changes.map((change) => {
    const concept = state?.bundle?.byPath.get(change.path);
    const upkeepFile = ['index.md', 'log.md'].includes(basename(change.path));
    return {
      change, upkeepFile,
      title: concept?.title ?? (upkeepFile ? (basename(change.path) === 'log.md' ? 'Change log' : `Folder listing (${change.path})`) : change.path),
      summary: summarizeChange(change.before, change.after, studio.people),
    };
  }), [changes, state?.bundle, studio.people]);
  const selected = items.filter((i) => !excluded.has(i.change.path));
  const suggestion = useMemo(() => {
    const pages = selected.filter((i) => !i.upkeepFile);
    if (pages.length === 0) return 'Update the knowledge base';
    const reviewsOnly = pages.every((i) => i.summary.reviewAdded && !i.summary.textChanged);
    const names = pages.slice(0, 2).map((i) => i.title).join(' and ') + (pages.length > 2 ? ` and ${pages.length - 2} more` : '');
    return `${reviewsOnly ? 'Review' : 'Update'} ${names}`;
  }, [selected]);

  if (!state) return <div className="page"><Empty title="Unknown domain" /></div>;

  const publish = async () => {
    const outcome = await studio.publish(domainId, { message: message.trim() || suggestion, mode, paths: selected.map((i) => i.change.path) }, upkeep);
    setResult(outcome);
    setMessage('');
  };

  return (
    <div className="page">
      <div className="head">
        <div>
          <div className="eyebrow"><button onClick={() => studio.go({ view: 'domain', domainId })}>{state.info.name}</button><span>/</span><span>Changes</span></div>
          <h1 className="title">{changes.length === 0 ? 'Nothing to publish' : `${changes.length} unpublished change${changes.length === 1 ? '' : 's'}`}</h1>
          <p className="lede">Your edits and reviews stay on this computer until you publish them. Others see them after that.</p>
        </div>
        <button className="btn" onClick={() => void studio.sync(domainId)}><RefreshCw size={15} />Get the latest version</button>
      </div>

      {result && (
        <div className="card signal">
          <div className="row"><Check size={18} style={{ color: 'var(--success)' }} /><b style={{ fontFamily: 'var(--display)', fontSize: 17 }}>{result.mode === 'proposal' ? 'Sent for review' : 'Published'}</b></div>
          {result.mode === 'proposal' ? (
            <>
              <p style={{ margin: 0 }}>Your changes are saved on the proposal <span className="mono">{result.branch}</span>. They reach everyone once an approver accepts them.</p>
              {result.reviewUrl && <div className="row"><a className="btn primary" href={result.reviewUrl} target="_blank" rel="noopener noreferrer" onClick={(e) => { if (studio.session.hostKind === 'desktop') { e.preventDefault(); studio.host.openExternal(result.reviewUrl!); } }}><GitPullRequestArrow size={16} />Open the review request<ExternalLink size={13} /></a></div>}
            </>
          ) : <p style={{ margin: 0 }}>Everyone who opens {state.info.name} now sees your changes. Reference: <span className="mono">{result.commit.slice(0, 7)}</span>.</p>}
        </div>
      )}

      {changes.length === 0 ? (
        !result && <div className="card"><Empty title="You are up to date">Edit a page or confirm one, and it shows up here.</Empty></div>
      ) : (
        <div className="cols">
          <div className="card flush">
            <div className="card-head"><h2 className="section">What changed</h2><span className="muted small">{selected.length} selected</span></div>
            {items.map(({ change, title, summary, upkeepFile }) => {
              const open = expanded === change.path;
              const before = change.before === null ? '' : splitFrontmatter(change.before).body;
              const after = change.after === null ? '' : splitFrontmatter(change.after).body;
              return (
                <div className="change" key={change.path}>
                  <div className="change-head">
                    <input type="checkbox" id={`pick-${change.path}`} aria-label={`Include ${title}`} checked={!excluded.has(change.path)} onChange={(e) => setExcluded((set) => { const next = new Set(set); if (e.target.checked) next.delete(change.path); else next.add(change.path); return next; })} />
                    <button className="icon-btn" aria-label={open ? 'Hide the details' : 'Show the details'} onClick={() => setExpanded(open ? null : change.path)}>{open ? <ChevronDown size={16} /> : <ChevronRight size={16} />}</button>
                    <div className="grow">
                      <b>{title}</b>{upkeepFile && <span className="badge muted" style={{ marginLeft: 8 }}>Kept in step automatically</span>}
                      <ul>{summary.lines.map((line, i) => <li key={i}>{line}</li>)}</ul>
                    </div>
                    {change.kind !== 'deleted' && !upkeepFile && <button className="btn sm ghost" onClick={() => studio.go({ view: 'page', domainId, path: change.path })}>Open</button>}
                    <button className="btn sm ghost danger" onClick={() => void studio.revert(domainId, [change.path])}><Undo2 size={14} />Discard</button>
                  </div>
                  {open && (
                    <div className="diff">
                      {before === after ? <span className="muted">The text is the same. Only the records of the page changed.</span>
                        : wordDiff(before, after).map((part, i) => part.kind === 'added' ? <ins key={i}>{part.text}</ins> : part.kind === 'removed' ? <del key={i}>{part.text}</del> : <span key={i}>{part.text}</span>)}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <div className="side">
            <div className="card">
              <span className="label">Share your changes</span>
              <button type="button" className={`choice ${mode === 'proposal' ? 'on' : ''}`} onClick={() => setMode('proposal')}>
                <Send size={18} /><div><b>Send for review</b><span>An approver of {state.info.name} checks your changes first. The usual way.</span></div>
              </button>
              <button type="button" className={`choice ${mode === 'direct' ? 'on' : ''}`} onClick={() => setMode('direct')}>
                <Upload size={18} /><div><b>Publish now</b><span>Everyone sees the changes at once. Works only if you are allowed to.</span></div>
              </button>
              <Field label="Describe the change" hint="One line that tells an approver what you did.">
                <input id="publish-message" type="text" value={message} placeholder={suggestion} onChange={(e) => setMessage(e.target.value)} />
              </Field>
              <label className="row small"><input id="publish-upkeep" type="checkbox" checked={upkeep} onChange={(e) => setUpkeep(e.target.checked)} />Update the change log and folder listings for me</label>
              <button className="btn primary" disabled={selected.length === 0 || studio.busy !== null} onClick={() => void publish()}>
                {mode === 'proposal' ? <><Send size={16} />Send {selected.length} change{selected.length === 1 ? '' : 's'} for review</> : <><Upload size={16} />Publish {selected.length} change{selected.length === 1 ? '' : 's'}</>}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
