// One knowledge page: read it, see how far to trust it, confirm it, edit it.

import {
  AlarmClock, ArrowDown, ArrowUp, Bold, Bot, Check, CircleAlert, ExternalLink, FileText, History, Italic, Link2,
  Lock, PenLine, Pencil, Plus, Quote, ShieldCheck, Trash2, UserRound,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Commit } from '../host/types';
import { appendVerified, patchFrontmatter, replaceBody } from '../okf/frontmatter';
import { describeActor, plainFinding, searchScore } from '../okf/insight';
import { emitTable, insertBlock, moveBlock, parseTable, renderMarkdown, replaceBlock, splitBlocks, syncFootnotes, type Block, type TableData } from '../okf/markdown';
import type { Concept } from '../okf/model';
import { asList, footnoteDefinition, footnoteLabels, isRecord, proseLines, relativeLink } from '../okf/util';
import { slugify } from '../okf/insight';
import { Empty, Field, Modal, Prose, StatusBadge, TagInput, trustView } from './parts';
import { formatDate, relativeDays, useStudio, type DomainState } from './store';

function citationOrder(body: string): string[] {
  const labels: string[] = [];
  for (const line of proseLines(body)) {
    const definition = footnoteDefinition(line.text);
    for (const label of footnoteLabels(line.text)) {
      if (label !== definition && !labels.includes(label)) labels.push(label);
    }
  }
  return labels;
}

const nowIso = () => new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
const addMonths = (months: number) => {
  const date = new Date();
  date.setUTCMonth(date.getUTCMonth() + months);
  return date.toISOString().slice(0, 10);
};

export function ConceptPage({ domainId, path, edit }: { domainId: string; path: string; edit?: boolean }) {
  const studio = useStudio();
  const { go, now, actorName, host } = studio;
  const state = studio.domain(domainId);
  const concept = state?.bundle?.byPath.get(path);
  const [editing, setEditing] = useState(Boolean(edit));
  const [confirming, setConfirming] = useState(false);
  const [activeCite, setActiveCite] = useState<string | null>(null);
  const [commits, setCommits] = useState<Commit[]>([]);

  useEffect(() => { setEditing(Boolean(edit)); setActiveCite(null); }, [domainId, path, edit]);
  useEffect(() => {
    let live = true;
    host.history(domainId, path).then((list) => { if (live) setCommits(list.slice(0, 8)); }).catch(() => undefined);
    return () => { live = false; };
  }, [host, domainId, path, concept?.raw]);

  const citations = useMemo(() => new Map((concept?.citations ?? []).map((label, i) => [label, i + 1])), [concept]);
  const blocks = useMemo(
    () => (concept ? splitBlocks(concept.body, { citations }, concept.type === 'Attested Computation') : []),
    [concept, citations],
  );

  if (!state?.bundle || !concept) {
    return <div className="page"><div className="card"><Empty title="This page does not exist">It may have been moved or removed.</Empty></div></div>;
  }
  const bundle = state.bundle;
  const view = trustView(concept, actorName, 22);
  const backlinks = (bundle.backlinks.get(path) ?? []).map((p) => bundle.byPath.get(p)).filter((c): c is Concept => Boolean(c));
  const findings = bundle.findings.filter((f) => f.path === path && f.level !== 'info');
  const pending = state.changes.find((c) => c.path === path);
  const folder = path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '';
  const replacement = concept.replacementPath ? bundle.byPath.get(concept.replacementPath) : undefined;
  const tone = concept.current && concept.stale && view.tone === 'ok' ? 'danger' : view.tone;

  const onCite = (label: string) => {
    setActiveCite(label);
    document.getElementById(`source-${label}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  };

  if (editing) {
    return <Editor state={state} concept={concept} onClose={() => { setEditing(false); go({ view: 'page', domainId, path }); }} />;
  }

  return (
    <div className="page">
      <div className="head">
        <div>
          <div className="eyebrow">
            <button onClick={() => go({ view: 'domain', domainId })}>{state.info.name}</button><span>/</span>
            <button onClick={() => go({ view: 'browse', domainId })}>{folder || 'pages'}</button><span>/</span><span>{concept.type}</span>
          </div>
          <h1 className="title">{concept.title}</h1>
          {concept.description && <p className="lede">{concept.description}</p>}
          <div className="row">
            <StatusBadge concept={concept} />
            {concept.tags.map((tag) => <span className="chip" key={tag}>{tag}</span>)}
            {pending && <span className="badge auto"><PenLine size={13} />Unpublished changes</span>}
          </div>
        </div>
      </div>

      <div className={`trust ${tone}`}>
        <span className="trust-icon">{view.icon}</span>
        <div>
          <b>{view.headline}</b>
          <div className="facts">
            {concept.lastReview && <span><Check size={14} />{concept.lastReview.by.startsWith('human:') ? 'Reviewed' : 'Checked'} {formatDate(concept.lastReview.at)}</span>}
            {concept.verifiedBeforeChange && concept.verified.length > 0 && (
              <span><History size={14} />{actorName(concept.verified[concept.verified.length - 1].by)} reviewed an earlier version on {formatDate(concept.verified[concept.verified.length - 1].at)}</span>
            )}
            {concept.generated && (
              <span>{describeActor(concept.generated.by).kind === 'agent' ? <Bot size={14} /> : <UserRound size={14} />}Written by {actorName(concept.generated.by)}{concept.generated.at ? ` on ${formatDate(concept.generated.at)}` : ''}</span>
            )}
            {concept.current && concept.staleAfter && (
              <span style={concept.stale ? { color: 'var(--danger)', fontWeight: 600 } : undefined}>
                <AlarmClock size={14} />{concept.staleMalformed ? 'The review-by date cannot be read' : concept.stale
                  ? `Review overdue since ${formatDate(concept.staleAfter)}`
                  : `Next review by ${formatDate(concept.staleAfter)} (${relativeDays(concept.staleAtMs!, now)})`}
              </span>
            )}
            {concept.current && !concept.staleAfter && <span className="muted"><AlarmClock size={14} />No review date set</span>}
          </div>
        </div>
        <div className="row">
          {concept.current && <button className="btn primary" onClick={() => setConfirming(true)}><ShieldCheck size={16} />Confirm it is correct</button>}
          <button className="btn" onClick={() => setEditing(true)}><Pencil size={15} />Edit</button>
        </div>
      </div>

      {concept.status === 'deprecated' && (
        <div className="note warn"><History size={16} /><span>This page is retired and kept for history.{' '}
          {replacement ? <>Use <a href="#" onClick={(e) => { e.preventDefault(); go({ view: 'page', domainId, path: replacement.path }); }}>{replacement.title}</a> instead.</> : 'No replacement is recorded.'}</span></div>
      )}
      {concept.status === 'draft' && <div className="note accent"><PenLine size={16} /><span>This is a draft. It may be incomplete and its owner has not signed it off.</span></div>}
      {concept.stale && concept.current && <div className="note danger"><AlarmClock size={16} /><span>The review date has passed. The content is not necessarily wrong, but someone must check it again.</span></div>}

      <div className="cols">
        <div className="card">
          {concept.computation && <ComputationNote concept={concept} />}
          <div className="prose">
            {blocks.filter((b) => b.kind !== 'footnotes').map((block) => (
              <div className="block" key={block.index}><Prose html={block.html} domainId={domainId} path={path} onCite={onCite} activeCite={activeCite} /></div>
            ))}
            {blocks.length === 0 && <p className="muted">This page has no text yet.</p>}
          </div>
        </div>

        <div className="side">
          <div className="card">
            <span className="label">Sources ({concept.sources.length})</span>
            {concept.sources.length === 0 && <span className="small muted">No source is recorded. Readers cannot check where this comes from.</span>}
            {concept.sources.map((source, i) => {
              const number = source.id ? citations.get(source.id) : undefined;
              const target = /\s/.test(source.resource) ? null : studio.resolveLink(domainId, path, source.resource);
              const open = () => {
                if (target?.kind === 'page') go({ view: 'page', domainId: target.domainId, path: target.path });
                else if (target?.kind === 'external') host.openExternal(target.url);
              };
              return (
                <div key={i} id={source.id ? `source-${source.id}` : undefined} className={`source ${source.id && source.id === activeCite ? 'on' : ''}`}>
                  <span className="n">{number ?? '·'}</span>
                  <div style={{ minWidth: 0 }}>
                    <b>{source.title ?? source.resource}</b>
                    {target?.kind === 'page' && <small><a href="#" onClick={(e) => { e.preventDefault(); open(); }}>Open the page{target.domainId !== domainId ? ` in ${studio.domain(target.domainId)?.info.name}` : ''}</a></small>}
                    {target?.kind === 'external' && <small><a href={target.url} target="_blank" rel="noopener noreferrer" onClick={(e) => { if (studio.session.hostKind === 'desktop') { e.preventDefault(); open(); } }}>{new URL(target.url).host} <ExternalLink size={11} /></a></small>}
                    {!target && <small>{source.resource}</small>}
                    {source.author && <small>From {actorName(source.author)}</small>}
                    {source.lastModified && <small>Source last changed {formatDate(source.lastModified)}</small>}
                    {source.usageCount !== undefined && <small>Used about {source.usageCount.toLocaleString('en-GB')} times{source.usageWindow ? ` (${formatDate(source.usageWindow.from)} to ${formatDate(source.usageWindow.to)})` : ''}</small>}
                  </div>
                </div>
              );
            })}
          </div>

          {findings.length > 0 && (
            <div className="card">
              <span className="label">To fix on this page</span>
              {findings.map((f, i) => <div className="note warn" key={i}><CircleAlert size={15} /><span>{plainFinding(f)}{f.line ? <span className="muted"> (line {f.line})</span> : null}</span></div>)}
            </div>
          )}

          {backlinks.length > 0 && (
            <div className="card">
              <span className="label">Used by</span>
              <div className="linklist">{backlinks.map((c) => <button key={c.path} onClick={() => go({ view: 'page', domainId, path: c.path })}><FileText size={14} />{c.title}</button>)}</div>
            </div>
          )}

          <div className="card">
            <span className="label">History</span>
            {commits.length === 0 ? <span className="small muted">No published change yet.</span>
              : <div className="timeline">{commits.map((c) => <div key={c.id}><b>{c.message}</b><small>{c.author} · {formatDate(c.date)}</small></div>)}</div>}
          </div>

          <div className="card">
            <details className="tech">
              <summary>Technical details</summary>
              <dl className="kv">
                <dt>File</dt><dd>{path}</dd>
                <dt>OKF trust tier</dt><dd>{concept.trust}</dd>
                <dt>Status</dt><dd>{concept.statusRaw}</dd>
                {concept.generated && <><dt>generated.by</dt><dd>{concept.generated.by}</dd></>}
                {concept.verified.map((e, i) => <span key={i} style={{ display: 'contents' }}><dt>verified[{i}]</dt><dd>{e.by} · {e.at}{e.current ? '' : ' (before the last change)'}</dd></span>)}
                {concept.resource && <><dt>resource</dt><dd>{concept.resource}</dd></>}
                {concept.extensionKeys.length > 0 && <><dt>Other keys (kept)</dt><dd>{concept.extensionKeys.join(', ')}</dd></>}
              </dl>
            </details>
          </div>
        </div>
      </div>

      {confirming && <ConfirmDialog state={state} concept={concept} onClose={() => setConfirming(false)} />}
    </div>
  );
}

function ComputationNote({ concept }: { concept: Concept }) {
  const c = concept.computation!;
  return (
    <div className="note accent">
      <Lock size={16} />
      <div>
        <b>Sanctioned calculation</b>{c.runtime ? <> on <span className="mono">{c.runtime}</span></> : null}.
        {' '}Anyone who needs this figure runs exactly this calculation{c.parameters.length > 0 && <> and supplies {c.parameters.map((p) => `${p.name} (${p.type}${p.required ? ', required' : ''})`).join(', ')}</>}.
        {' '}{c.attestable ? 'Each run can be checked against it.' : 'It cannot be checked automatically yet.'} The calculation itself is managed by its owners and cannot be changed here.
      </div>
    </div>
  );
}

// ---- confirm ---------------------------------------------------------------

function ConfirmDialog({ state, concept, onClose }: { state: DomainState; concept: Concept; onClose(): void }) {
  const studio = useStudio();
  const [next, setNext] = useState<'keep' | '3' | '6' | '12'>(concept.stale || !concept.staleAfter ? '6' : 'keep');
  const profile = studio.session.profile;
  const self = concept.generated?.by === studio.actor;

  const confirm = async () => {
    if (!studio.actor) return;
    let raw = appendVerified(concept.raw, { by: studio.actor, at: nowIso() });
    if (next !== 'keep') raw = patchFrontmatter(raw, { stale_after: addMonths(Number(next)) });
    await studio.write(state.info.id, concept.path, raw);
    studio.toast(`Recorded: reviewed by ${profile?.name}. Publish it to share it.`);
    onClose();
  };

  if (!profile) {
    return (
      <Modal title="Tell us who you are first" onClose={onClose} footer={<button className="btn primary" onClick={() => { onClose(); studio.go({ view: 'connect' }); }}>Set up my profile</button>}>
        <p style={{ margin: 0 }}>A review is recorded under your name. The Studio never guesses a name from the computer, so set your profile once.</p>
      </Modal>
    );
  }
  return (
    <Modal title="Confirm this page is correct" onClose={onClose} footer={<>
      <button className="btn ghost" onClick={onClose}>Cancel</button>
      <button className="btn primary" onClick={() => void confirm()}><ShieldCheck size={16} />Yes, I confirm</button>
    </>}>
      <p style={{ margin: 0 }}>You are stating that you read <b>{concept.title}</b> today and that what it says is right. It will show as:</p>
      <div className="note ok"><ShieldCheck size={16} /><span>Reviewed by {profile.name} on {formatDate(Date.now())}</span></div>
      {self && <div className="note warn"><CircleAlert size={16} /><span>You wrote the current version yourself. A second person's review carries more weight.</span></div>}
      <Field label="When should it be reviewed again?">
        <div className="seg">
          {concept.staleAfter && !concept.stale && <button type="button" className={next === 'keep' ? 'on' : ''} onClick={() => setNext('keep')}>Keep {formatDate(concept.staleAfter)}</button>}
          <button type="button" className={next === '3' ? 'on' : ''} onClick={() => setNext('3')}>In 3 months</button>
          <button type="button" className={next === '6' ? 'on' : ''} onClick={() => setNext('6')}>In 6 months</button>
          <button type="button" className={next === '12' ? 'on' : ''} onClick={() => setNext('12')}>In a year</button>
        </div>
      </Field>
      <p className="small muted" style={{ margin: 0 }}>Nothing is shared until you publish from "Changes".</p>
    </Modal>
  );
}

// ---- edit ------------------------------------------------------------------

interface SourceDraft {
  /** The entry as the file has it; unknown keys in it are kept. */
  original: Record<string, unknown>;
  id: string;
  title: string;
  resource: string;
}

interface Draft {
  title: string;
  description: string;
  tags: string[];
  status: 'stable' | 'draft' | 'deprecated';
  staleAfter: string;
  supersededBy: string;
  sources: SourceDraft[];
  body: string;
}

function draftOf(concept: Concept): Draft {
  return {
    title: typeof concept.meta.title === 'string' ? concept.meta.title : '',
    description: concept.description ?? '',
    tags: concept.tags,
    status: concept.status === 'other' ? 'stable' : concept.status,
    staleAfter: concept.staleAfter ?? '',
    supersededBy: concept.supersededBy ?? '',
    sources: asList(concept.meta.sources).filter(isRecord).map((entry) => ({
      original: entry, id: String(entry.id ?? ''), title: String(entry.title ?? ''), resource: String(entry.resource ?? ''),
    })),
    body: concept.body.replace(/\r\n/g, '\n'),
  };
}

function Editor({ state, concept, onClose }: { state: DomainState; concept: Concept; onClose(): void }) {
  const studio = useStudio();
  const domainId = state.info.id;
  const initial = useMemo(() => draftOf(concept), [concept]);
  const [draft, setDraft] = useState(initial);
  const [open, setOpen] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((d) => ({ ...d, [key]: value }));

  const order = useMemo(() => citationOrder(draft.body), [draft.body]);
  const citations = useMemo(() => new Map(order.map((label, i) => [label, i + 1])), [order]);
  const locked = concept.type === 'Attested Computation';
  const blocks = useMemo(() => splitBlocks(draft.body, { citations }, locked), [draft.body, citations, locked]);

  const changes = useMemo(() => {
    const out: Record<string, unknown> = {};
    if (draft.title !== initial.title) out.title = draft.title.trim() || undefined;
    if (draft.description !== initial.description) out.description = draft.description.trim() || undefined;
    if (JSON.stringify(draft.tags) !== JSON.stringify(initial.tags)) out.tags = draft.tags.length ? draft.tags : undefined;
    if (draft.status !== initial.status) out.status = draft.status === 'stable' ? undefined : draft.status;
    if (draft.staleAfter !== initial.staleAfter) out.stale_after = draft.staleAfter || undefined;
    const superseded = draft.status === 'deprecated' ? draft.supersededBy : '';
    if (superseded !== (concept.status === 'deprecated' ? initial.supersededBy : initial.supersededBy)) out.superseded_by = superseded || undefined;
    const plain = (list: SourceDraft[]) => JSON.stringify(list.map((s) => [s.id, s.title, s.resource]));
    if (plain(draft.sources) !== plain(initial.sources)) {
      const list = draft.sources.filter((s) => s.resource.trim()).map((s) => {
        const entry: Record<string, unknown> = { ...s.original };
        entry.id = s.id || slugify(s.title || s.resource).slice(0, 40);
        entry.resource = s.resource.trim();
        if (s.title.trim()) entry.title = s.title.trim(); else delete entry.title;
        return entry;
      });
      out.sources = list.length ? list : undefined;
    }
    return out;
  }, [draft, initial, concept]);
  const bodyChanged = draft.body !== initial.body;
  const dirty = bodyChanged || Object.keys(changes).length > 0;

  const applyBody = (next: string) => { set('body', next); };

  const save = async (meaning: boolean) => {
    const titles = new Map(draft.sources.filter((s) => s.id).map((s) => [s.id, s.title || s.resource]));
    let raw = concept.raw;
    const patch = { ...changes };
    if (meaning && studio.actor) patch.generated = { by: studio.actor, at: nowIso() };
    if (Object.keys(patch).length > 0) raw = patchFrontmatter(raw, patch);
    if (bodyChanged) raw = replaceBody(raw, syncFootnotes(draft.body, order, titles));
    await studio.write(domainId, concept.path, raw);
    studio.toast(meaning ? 'Saved. This version needs a fresh review.' : 'Saved.');
    onClose();
  };

  return (
    <div className="page">
      <div className="head">
        <div>
          <div className="eyebrow"><button onClick={onClose}>{state.info.name}</button><span>/</span><span>Editing</span></div>
          <h1 className="title">{draft.title || concept.title}</h1>
        </div>
      </div>

      <div className="card">
        <span className="label">About this page</span>
        <div className="form-grid">
          <Field label="Title"><input id="edit-title" type="text" value={draft.title} onChange={(e) => set('title', e.target.value)} /></Field>
          <Field label="Review again by" hint="After this date the page shows as overdue."><input id="edit-stale" type="date" value={/^\d{4}-\d{2}-\d{2}/.test(draft.staleAfter) ? draft.staleAfter.slice(0, 10) : ''} onChange={(e) => set('staleAfter', e.target.value)} /></Field>
          <Field label="Summary" hint="One sentence. It appears in lists and search results." wide><textarea id="edit-description" value={draft.description} onChange={(e) => set('description', e.target.value)} rows={2} /></Field>
          <Field label="Tags"><TagInput id="edit-tags" value={draft.tags} onChange={(tags) => set('tags', tags)} /></Field>
          <div className="field">
            <span>Status</span>
            <div className="seg">
              {(['stable', 'draft', 'deprecated'] as const).map((s) => (
                <button key={s} type="button" className={draft.status === s ? 'on' : ''} onClick={() => set('status', s)}>{{ stable: 'Published', draft: 'Draft', deprecated: 'Retired' }[s]}</button>
              ))}
            </div>
          </div>
          {draft.status === 'deprecated' && (
            <Field label="Replaced by" hint="The page people should use instead." wide>
              <select id="edit-superseded" value={draft.supersededBy} onChange={(e) => set('supersededBy', e.target.value)}>
                <option value="">No replacement</option>
                {state.bundle!.concepts.filter((c) => c.path !== concept.path && c.status !== 'deprecated').map((c) => <option key={c.path} value={`/${c.path}`}>{c.title}</option>)}
              </select>
            </Field>
          )}
        </div>
      </div>

      <div className="card">
        <div className="card-head"><span className="label">Sources</span>
          <button className="btn sm" onClick={() => set('sources', [...draft.sources, { original: {}, id: '', title: '', resource: '' }])}><Plus size={14} />Add a source</button></div>
        {draft.sources.length === 0 && <span className="small muted">Add where this knowledge comes from, so readers can check it.</span>}
        {draft.sources.map((source, i) => (
          <div className="form-grid" key={i} style={{ gridTemplateColumns: 'minmax(0,1fr) minmax(0,1.3fr) auto', alignItems: 'end' }}>
            <Field label={i === 0 ? 'Name' : ''}><input id={`source-title-${i}`} type="text" aria-label="Source name" placeholder="Revenue recognition policy" value={source.title} onChange={(e) => set('sources', draft.sources.map((s, j) => (j === i ? { ...s, title: e.target.value } : s)))} /></Field>
            <Field label={i === 0 ? 'Link, or where to find it' : ''}><input id={`source-resource-${i}`} type="text" aria-label="Source link" placeholder="https://… or a page of this knowledge base" value={source.resource} onChange={(e) => set('sources', draft.sources.map((s, j) => (j === i ? { ...s, resource: e.target.value } : s)))} /></Field>
            <button className="icon-btn danger" aria-label="Remove this source" onClick={() => set('sources', draft.sources.filter((_, j) => j !== i))}><Trash2 size={16} /></button>
          </div>
        ))}
      </div>

      <div className="card">
        <span className="label">Text</span>
        {concept.computation && <ComputationNote concept={concept} />}
        <div className="prose">
          {blocks.map((block) => block.kind === 'footnotes' ? null : open === block.index ? (
            <BlockEditor key={`e${block.index}`} block={block} state={state} concept={concept} sources={draft.sources} citations={citations}
              onCancel={() => setOpen(null)}
              onDone={(raw) => { applyBody(replaceBlock(draft.body, block, raw)); setOpen(null); }} />
          ) : (
            <div key={block.index} className={`block ${block.locked ? 'locked' : 'editable'}`}>
              {block.locked ? (
                <div className="row small muted" style={{ marginBottom: 6 }}><Lock size={13} />Sanctioned calculation, read only</div>
              ) : (
                <div className="block-tools">
                  <button className="icon-btn" title="Edit this part" onClick={() => setOpen(block.index)}><Pencil size={15} /></button>
                  <button className="icon-btn" title="Move up" onClick={() => applyBody(moveBlock(draft.body, blocks, block.index, -1))}><ArrowUp size={15} /></button>
                  <button className="icon-btn" title="Move down" onClick={() => applyBody(moveBlock(draft.body, blocks, block.index, 1))}><ArrowDown size={15} /></button>
                  <button className="icon-btn" title="Add a part below" onClick={() => { applyBody(insertBlock(draft.body, block, 'New paragraph.')); setOpen(block.index + 1); }}><Plus size={15} /></button>
                  <button className="icon-btn danger" title="Remove this part" onClick={() => applyBody(replaceBlock(draft.body, block, ''))}><Trash2 size={15} /></button>
                </div>
              )}
              <div onDoubleClick={() => !block.locked && setOpen(block.index)}><Prose html={block.html} domainId={domainId} path={concept.path} /></div>
            </div>
          ))}
        </div>
        <div className="add-block">
          <span className="small muted">Add at the end:</span>
          {([['Paragraph', 'New paragraph.'], ['Heading', '# New section'], ['List', '* First point\n* Second point'], ['Table', '| Item | Value |\n|---|---|\n|  |  |']] as const).map(([name, text]) => (
            <button key={name} className="btn sm" onClick={() => { const last = [...blocks].reverse().find((b) => b.kind !== 'footnotes') ?? null; applyBody(insertBlock(draft.body, last, text)); setOpen(last ? last.index + 1 : 0); }}><Plus size={13} />{name}</button>
          ))}
        </div>
        <div className="savebar">
          <span className="small muted" style={{ flex: 1 }}>{dirty ? 'Hover a part of the text to edit it. Parts you do not touch stay exactly as they are.' : 'Nothing changed yet. Hover a part of the text and choose the pencil.'}</span>
          <button className="btn ghost" onClick={onClose}>Cancel</button>
          <button className="btn primary" disabled={!dirty || open !== null} onClick={() => setSaving(true)}><Check size={16} />Save</button>
        </div>
      </div>

      {saving && <SaveDialog bodyChanged={bodyChanged} hadReview={concept.verified.some((e) => e.current)} onClose={() => setSaving(false)} onSave={(meaning) => { setSaving(false); void save(meaning); }} />}
    </div>
  );
}

function SaveDialog({ bodyChanged, hadReview, onClose, onSave }: { bodyChanged: boolean; hadReview: boolean; onClose(): void; onSave(meaning: boolean): void }) {
  const [meaning, setMeaning] = useState(bodyChanged);
  return (
    <Modal title="What did you change?" onClose={onClose} footer={<>
      <button className="btn ghost" onClick={onClose}>Back</button>
      <button className="btn primary" onClick={() => onSave(meaning)}><Check size={16} />Save</button>
    </>}>
      <button type="button" className={`choice ${meaning ? 'on' : ''}`} onClick={() => setMeaning(true)}>
        <PenLine size={18} /><div><b>What the page says</b><span>A rule, a number, a definition or a step is different now. You are recorded as the author{hadReview ? ', and the earlier review no longer counts until someone confirms the new version' : ''}.</span></div>
      </button>
      <button type="button" className={`choice ${!meaning ? 'on' : ''}`} onClick={() => setMeaning(false)}>
        <Check size={18} /><div><b>Only how it reads</b><span>A typo, wording, layout, a tag or a link. The meaning is the same, so existing reviews stay valid.</span></div>
      </button>
    </Modal>
  );
}

function BlockEditor({ block, state, concept, sources, citations, onDone, onCancel }: {
  block: Block; state: DomainState; concept: Concept; sources: SourceDraft[]; citations: Map<string, number>;
  onDone(raw: string): void; onCancel(): void;
}) {
  const studio = useStudio();
  const [text, setText] = useState(block.raw);
  const [table, setTable] = useState<TableData | null>(block.kind === 'table' ? parseTable(block.raw) : null);
  const [linking, setLinking] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { area.current?.focus(); }, []);

  const wrap = (before: string, after = before, placeholder = 'text') => {
    const el = area.current;
    if (!el) return;
    const { selectionStart: s, selectionEnd: e } = el;
    const selected = text.slice(s, e) || placeholder;
    const next = text.slice(0, s) + before + selected + after + text.slice(e);
    setText(next);
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(s + before.length, s + before.length + selected.length); });
  };
  const insert = (snippet: string) => {
    const el = area.current;
    const at = el ? el.selectionEnd : text.length;
    setText(text.slice(0, at) + snippet + text.slice(at));
    requestAnimationFrame(() => el?.focus());
  };

  if (table) {
    const setCell = (r: number, c: number, value: string) => setTable({ ...table, rows: table.rows.map((row, i) => (i === r ? row.map((cell, j) => (j === c ? value : cell)) : row)) });
    return (
      <div className="block-editor">
        <div className="scroll-x">
          <table className="cellgrid">
            <thead><tr>{table.header.map((h, c) => <th key={c}><input aria-label={`Column ${c + 1} heading`} value={h} onChange={(e) => setTable({ ...table, header: table.header.map((x, j) => (j === c ? e.target.value : x)) })} /></th>)}<th /></tr></thead>
            <tbody>
              {table.rows.map((row, r) => (
                <tr key={r}>{row.map((cell, c) => <td key={c}><input aria-label={`Row ${r + 1}, column ${c + 1}`} value={cell} onChange={(e) => setCell(r, c, e.target.value)} /></td>)}
                  <td><button className="icon-btn danger" aria-label="Remove this row" onClick={() => setTable({ ...table, rows: table.rows.filter((_, i) => i !== r) })}><Trash2 size={15} /></button></td></tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="toolbar">
          <button className="btn sm" onClick={() => setTable({ ...table, rows: [...table.rows, table.header.map(() => '')] })}><Plus size={13} />Row</button>
          <button className="btn sm" onClick={() => setTable({ header: [...table.header, 'New column'], rows: table.rows.map((r) => [...r, '']) })}><Plus size={13} />Column</button>
          <span style={{ flex: 1 }} />
          <button className="btn sm ghost" onClick={onCancel}>Cancel</button>
          <button className="btn sm primary" onClick={() => onDone(emitTable(table))}><Check size={14} />Done</button>
        </div>
      </div>
    );
  }

  const cited = sources.filter((s) => s.id);
  return (
    <div className="block-editor">
      <div className="toolbar">
        {block.kind !== 'code' && <>
          <button className="icon-btn" title="Bold" onClick={() => wrap('**')}><Bold size={16} /></button>
          <button className="icon-btn" title="Italic" onClick={() => wrap('*')}><Italic size={16} /></button>
          <span className="sep" />
          <button className="btn sm ghost" onClick={() => setLinking(true)}><Link2 size={14} />Link to a page</button>
          {cited.length > 0 && (
            <select aria-label="Cite a source" value="" onChange={(e) => { if (e.target.value) insert(`[^${e.target.value}]`); }} className="input" style={{ width: 'auto', padding: '4px 8px', fontSize: 13 }}>
              <option value="">Cite a source…</option>
              {cited.map((s) => <option key={s.id} value={s.id}>{s.title || s.resource}</option>)}
            </select>
          )}
        </>}
        {block.kind === 'code' && <span className="small muted"><Quote size={13} /> Code is kept exactly as typed.</span>}
      </div>
      <textarea ref={area} className={block.kind === 'code' ? 'code' : ''} value={text} onChange={(e) => setText(e.target.value)} rows={Math.min(16, Math.max(3, text.split('\n').length + 1))} aria-label="Text of this part" />
      {block.kind !== 'code' && (
        <div className="preview"><span className="label">How it will read</span>
          <div className="prose"><Prose html={renderMarkdown(text, { citations })} domainId={state.info.id} path={concept.path} /></div></div>
      )}
      <div className="toolbar">
        <span className="small muted" style={{ flex: 1 }}>{block.kind === 'heading' ? 'Start with # for a section title, ## for a smaller one.' : block.kind === 'list' ? 'One point per line, starting with * or 1.' : ''}</span>
        <button className="btn sm ghost" onClick={onCancel}>Cancel</button>
        <button className="btn sm primary" onClick={() => onDone(text)}><Check size={14} />Done</button>
      </div>
      {linking && <LinkPicker fromDomain={state.info.id} fromPath={concept.path} onClose={() => setLinking(false)} onPick={(title, href) => {
        setLinking(false);
        const el = area.current;
        const s = el?.selectionStart ?? text.length;
        const e = el?.selectionEnd ?? text.length;
        const label = text.slice(s, e) || title;
        setText(`${text.slice(0, s)}[${label}](${href})${text.slice(e)}`);
      }} />}
      {studio.busy && null}
    </div>
  );
}

function LinkPicker({ fromDomain, fromPath, onPick, onClose }: { fromDomain: string; fromPath: string; onPick(title: string, href: string): void; onClose(): void }) {
  const studio = useStudio();
  const [query, setQuery] = useState('');
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const hits = studio.domains.flatMap((d) => (d.bundle?.concepts ?? []).map((c) => ({ domain: d, concept: c, score: searchScore(c, words) })))
    .filter((h) => h.score > 0 && !(h.domain.info.id === fromDomain && h.concept.path === fromPath) && h.concept.status !== 'deprecated')
    .sort((a, b) => Number(b.domain.info.id === fromDomain) - Number(a.domain.info.id === fromDomain) || b.score - a.score).slice(0, 12);
  return (
    <Modal title="Link to a page" onClose={onClose} wide>
      <input className="input" id="link-search" autoFocus placeholder="Search by name, in every domain" value={query} onChange={(e) => setQuery(e.target.value)} />
      <div className="queue" style={{ margin: '0 -22px' }}>
        {hits.map((h) => {
          const same = h.domain.info.id === fromDomain;
          return (
            <button key={h.domain.info.id + h.concept.path} className="queue-item" style={{ padding: '10px 22px' }}
              onClick={() => onPick(h.concept.title, same ? relativeLink(fromPath, h.concept.path) : studio.pageUrl(h.domain.info.id, h.concept.path))}>
              <span className="grow"><b>{h.concept.title}</b><span>{h.domain.info.name} · {h.concept.type}</span></span>
              {!same && <span className="badge auto">Other domain</span>}
            </button>
          );
        })}
        {hits.length === 0 && <Empty title="No page found" />}
      </div>
    </Modal>
  );
}
