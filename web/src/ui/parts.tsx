// Small pieces shared by the screens: the brand marks, trust pills, the
// rendered-Markdown surface, dialogs and form helpers.

import { AlarmClock, Bot, Check, CircleAlert, FilePen, History, ShieldAlert, ShieldCheck, ShieldQuestion, X } from 'lucide-react';
import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';
import { ATTENTION_LABEL, attentionOf, type Health } from '../okf/insight';
import type { Concept } from '../okf/model';
import { formatDate, relativeDays, useStudio } from './store';

/** The ZB mark of zakaria.lu. */
export function Mark({ size = 30 }: { size?: number }) {
  return (
    <svg width={size} height={(size * 40) / 48} viewBox="0 0 48 40" fill="none" aria-hidden="true">
      <path d="M3 5h22L3 35h22M29 5v30h7a8 8 0 0 0 0-16h-7m0-14h6a7 7 0 0 1 0 14" stroke="currentColor" strokeWidth="3.5" strokeLinejoin="round" />
    </svg>
  );
}

/** The five-path Z signature. */
export function Signature() {
  return (
    <svg className="signature" viewBox="0 0 700 640" fill="none" aria-hidden="true">
      <path d="M-70 100H590L100 505H760" /><path d="M-70 126H564L126 479H760" /><path d="M-70 152H538L152 453H760" />
      <path d="M-70 178H512L178 427H760" /><path d="M-70 204H486L204 401H760" />
    </svg>
  );
}

export type Tone = 'ok' | 'auto' | 'warn' | 'danger' | 'muted';

export interface TrustView {
  tone: Tone;
  /** Two or three words for a pill. */
  short: string;
  /** One sentence for the page header. */
  headline: string;
  icon: ReactNode;
}

/** OKF trust tier and status in the words a business reader uses. */
export function trustView(concept: Concept, actorName: (raw: string) => string, iconSize = 14): TrustView {
  if (concept.status === 'deprecated') {
    return { tone: 'muted', short: 'Retired', headline: 'This page is retired', icon: <History size={iconSize} /> };
  }
  if (concept.status === 'other') {
    return { tone: 'muted', short: 'Not current', headline: `Not current (status "${concept.statusRaw}")`, icon: <CircleAlert size={iconSize} /> };
  }
  if (concept.trust === 'human-reviewed') {
    const who = concept.lastReview ? actorName(concept.lastReview.by) : 'a person';
    return { tone: 'ok', short: 'Reviewed', headline: `Reviewed by ${who}`, icon: <ShieldCheck size={iconSize} /> };
  }
  if (concept.trust === 'machine-confirmed') {
    return { tone: 'auto', short: 'Auto-checked', headline: 'Checked automatically, not yet by a person', icon: <Bot size={iconSize} /> };
  }
  if (concept.verifiedBeforeChange) {
    return { tone: 'warn', short: 'Changed since review', headline: 'Changed since the last review', icon: <ShieldAlert size={iconSize} /> };
  }
  return { tone: 'warn', short: 'Not reviewed', headline: 'Nobody has reviewed this page yet', icon: <ShieldQuestion size={iconSize} /> };
}

export function TrustBadge({ concept }: { concept: Concept }) {
  const { actorName } = useStudio();
  const view = trustView(concept, actorName);
  return <span className={`badge ${view.tone}`} title={`OKF trust tier: ${concept.trust}`}>{view.icon}{view.short}</span>;
}

export function FreshBadge({ concept }: { concept: Concept }) {
  const { now } = useStudio();
  if (!concept.current) return null;
  if (concept.stale) {
    return (
      <span className="badge danger" title={concept.staleMalformed ? 'The review-by date cannot be read' : `Review was due ${formatDate(concept.staleAfter)}`}>
        <AlarmClock size={14} />Overdue
      </span>
    );
  }
  if (attentionOf(concept, now).includes('due-soon') && concept.staleAtMs !== null) {
    return <span className="badge warn" title={`Review due ${formatDate(concept.staleAfter)}`}><AlarmClock size={14} />Due {relativeDays(concept.staleAtMs, now)}</span>;
  }
  return null;
}

export function StatusBadge({ concept }: { concept: Concept }) {
  if (concept.status === 'draft') return <span className="badge outline"><FilePen size={13} />Draft</span>;
  return null;
}

export function Badges({ concept }: { concept: Concept }) {
  return <span className="row" style={{ gap: 6 }}><TrustBadge concept={concept} /><FreshBadge concept={concept} /><StatusBadge concept={concept} /></span>;
}

export function attentionTone(concept: Concept, now: number): Tone {
  const reasons = attentionOf(concept, now);
  if (reasons.includes('overdue')) return 'danger';
  if (reasons.some((r) => r === 'changed' || r === 'unreviewed' || r === 'due-soon')) return 'warn';
  if (reasons.includes('machine-only')) return 'auto';
  return concept.trust === 'human-reviewed' ? 'ok' : 'muted';
}

export function attentionText(concept: Concept, now: number): string {
  return attentionOf(concept, now).filter((r) => r !== 'machine-only' || concept.trust === 'machine-confirmed').map((r) => ATTENTION_LABEL[r]).join(' · ');
}

export function HealthBar({ health }: { health: Health }) {
  const total = Math.max(health.current, 1);
  const pct = (n: number) => `${(n / total) * 100}%`;
  return (
    <span className="healthbar" role="img" aria-label={`${health.humanReviewed} reviewed by a person, ${health.machineConfirmed} checked automatically, ${health.unverified} not reviewed`}>
      <i className="h" style={{ width: pct(health.humanReviewed) }} /><i className="m" style={{ width: pct(health.machineConfirmed) }} /><i className="u" style={{ width: pct(health.unverified) }} />
    </span>
  );
}

export function Legend() {
  return (
    <div className="legend">
      <span><i style={{ background: 'var(--success)' }} />Reviewed by a person</span>
      <span><i style={{ background: 'var(--accent)' }} />Checked automatically</span>
      <span><i style={{ background: 'var(--border-strong)' }} />Not reviewed</span>
    </div>
  );
}

export function ScoreRing({ score, size = 64 }: { score: number; size?: number }) {
  const r = size / 2 - 5;
  const c = 2 * Math.PI * r;
  const color = score >= 75 ? 'var(--success)' : score >= 45 ? 'var(--warning)' : 'var(--danger)';
  return (
    <span className="ring" style={{ width: size, height: size }} role="img" aria-label={`${score}% trusted`}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--surface-subtle)" strokeWidth="5" />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth="5" strokeLinecap="round"
          strokeDasharray={`${(score / 100) * c} ${c}`} transform={`rotate(-90 ${size / 2} ${size / 2})`} />
      </svg>
      <b style={{ fontSize: size * 0.27 }}>{score}</b>
    </span>
  );
}

export function Modal({ title, onClose, children, footer, wide }: { title: string; onClose(): void; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div className={`modal${wide ? ' wide' : ''}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-head"><h2>{title}</h2><button className="icon-btn" onClick={onClose} aria-label="Close"><X size={18} /></button></div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  );
}

export function Toasts() {
  const { toasts } = useStudio();
  return (
    <div className="toasts" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast ${t.tone === 'error' ? 'error' : ''}`}>
          {t.tone === 'error' ? <CircleAlert size={16} /> : <Check size={16} />}<span>{t.text}</span>
        </div>
      ))}
    </div>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return <div className="empty"><b>{title}</b>{children && <span>{children}</span>}</div>;
}

export function Field({ label, hint, children, wide }: { label: string; hint?: string; children: ReactNode; wide?: boolean }) {
  return <label className={`field${wide ? ' wide' : ''}`}><span>{label}</span>{children}{hint && <small>{hint}</small>}</label>;
}

export function TagInput({ value, onChange, id }: { value: string[]; onChange(next: string[]): void; id: string }) {
  const [text, setText] = useState('');
  const commit = () => {
    const tag = text.trim().replace(/,$/, '');
    if (tag && !value.includes(tag)) onChange([...value, tag]);
    setText('');
  };
  const onKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter' || event.key === ',') { event.preventDefault(); commit(); }
    if (event.key === 'Backspace' && text === '' && value.length > 0) onChange(value.slice(0, -1));
  };
  return (
    <div className="chips">
      {value.map((tag) => (
        <span className="chip" key={tag}>{tag}<button type="button" aria-label={`Remove ${tag}`} onClick={() => onChange(value.filter((t) => t !== tag))}><X size={12} /></button></span>
      ))}
      <input id={id} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={onKey} onBlur={commit} placeholder={value.length === 0 ? 'Type a tag and press Enter' : ''} />
    </div>
  );
}

/**
 * Rendered Markdown. Links to pages open inside the Studio, including links
 * into another domain's repository; citation chips report the source they name.
 */
export function Prose({ html, domainId, path, onCite, activeCite }: { html: string; domainId: string; path: string; onCite?(label: string): void; activeCite?: string | null }) {
  const { resolveLink, go, host, session } = useStudio();
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    root.querySelectorAll<HTMLAnchorElement>('a[data-href]').forEach((a) => {
      const href = a.dataset.href ?? '';
      const target = resolveLink(domainId, path, href);
      a.classList.remove('internal', 'cross', 'broken');
      if (target.kind === 'page') {
        a.classList.add(target.domainId === domainId ? 'internal' : 'cross');
        if (target.domainId !== domainId) a.title = 'Opens a page of another domain';
      } else if (target.kind === 'none' && !href.startsWith('#')) {
        a.classList.add('broken');
        a.title = 'This page does not exist yet';
      }
    });
    root.querySelectorAll<HTMLElement>('.cite').forEach((el) => el.classList.toggle('on', el.dataset.cite === activeCite));
  }, [html, domainId, path, resolveLink, activeCite]);

  const onClick = (event: MouseEvent<HTMLDivElement>) => {
    const element = event.target as HTMLElement;
    const cite = element.closest<HTMLElement>('.cite');
    if (cite?.dataset.cite) { onCite?.(cite.dataset.cite); return; }
    const anchor = element.closest<HTMLAnchorElement>('a[data-href]');
    if (!anchor) return;
    const target = resolveLink(domainId, path, anchor.dataset.href ?? '');
    if (target.kind === 'page') {
      event.preventDefault();
      go({ view: 'page', domainId: target.domainId, path: target.path });
    } else if (target.kind === 'external') {
      if (session.hostKind === 'desktop') { event.preventDefault(); host.openExternal(target.url); }
    } else {
      event.preventDefault();
    }
  };

  return <div ref={ref} onClick={onClick} dangerouslySetInnerHTML={{ __html: html }} />;
}
