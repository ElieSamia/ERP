'use client';
import Link from 'next/link';
import { useState } from 'react';
import { api } from '@/lib/client';
import { fmtDate, todayISO } from '@/lib/constants';
import { DateInput } from './DateInput';
import { useToast } from './Toast';

export type FU = { id: string; title: string; customer: string; date: string; note: string; kind?: 'visa'; href?: string };
export type PP = { id: string; ref: string; depart: string; level: string; text: string };
const plus = (n: number) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);

/** The dashboard's side pane: follow-ups (overdue, today, this week) with Done, and passports to check. */
export function FollowUpPane({ initial, passports }: { initial: FU[]; passports: PP[] }) {
  const [list, setList] = useState(initial);
  const [undo, setUndo] = useState<FU | null>(null);
  const [next, setNext] = useState<{ id: string; date: string; note: string } | null>(null);
  const toast = useToast();
  const today = todayISO();
  async function done(f: FU, nx?: { date: string; note: string }) {
    try {
      if (f.kind === 'visa') {
        const [vr, step] = f.id.split(':');
        await api(`/api/visas/requests/${vr}/step`, 'POST', { stepId: step, done: true });
        setList((l) => l.filter((x) => x.id !== f.id)); setUndo(f); setTimeout(() => setUndo((u) => (u?.id === f.id ? null : u)), 8000);
        return;
      }
      const r = await api<{ followUpDate: string; followUpNote: string }>(`/api/leads/${f.id}/followup`, 'POST', { action: 'done', ...(nx ? { next: nx } : {}) });
      setList((l) => {
        const rest = l.filter((x) => x.id !== f.id);
        return r.followUpDate && r.followUpDate <= plus(7) ? [...rest, { ...f, date: r.followUpDate, note: r.followUpNote }].sort((a, b) => a.date.localeCompare(b.date)) : rest;
      });
      setNext(null);
      if (!nx) { setUndo(f); setTimeout(() => setUndo((u) => (u?.id === f.id ? null : u)), 8000); } else toast(`Done. Next follow-up ${fmtDate(nx.date)}.`);
    } catch (e) { toast((e as Error).message, 'err'); }
  }
  async function revert(f: FU) {
    try { if (f.kind === 'visa') { const [vr, step] = f.id.split(':'); await api(`/api/visas/requests/${vr}/step`, 'POST', { stepId: step, done: false }); } else await api(`/api/leads/${f.id}/followup`, 'POST', { action: 'undo' }); setList((l) => [...l, f].sort((a, b) => a.date.localeCompare(b.date))); setUndo(null); }
    catch (e) { toast((e as Error).message, 'err'); }
  }
  const groups: [string, FU[]][] = [
    ['Overdue', list.filter((f) => f.date < today)], ['Today', list.filter((f) => f.date === today)], ['This week', list.filter((f) => f.date > today)],
  ];
  return (
    <aside className="fupane" aria-label="Needs attention">
      <h2>Follow-ups</h2>
      {undo && <div className="fu-undo" role="status">Marked done: {undo.title} <button className="linkbtn" onClick={() => revert(undo)}>Undo</button></div>}
      {list.length === 0 ? <p className="muted">Nothing due this week.</p> : groups.filter(([, g]) => g.length).map(([name, g]) => (
        <section key={name}><h3 className={name === 'Overdue' ? 'late' : ''}>{name} <span className="muted">({g.length})</span></h3>
          <ul>{g.map((f) => (
            <li key={f.id}>
              <Link href={f.href ?? `/crm/${f.id}`}>{f.kind === 'visa' && <span className="badge" style={{ marginRight: 4 }}>Visa</span>}<b>{f.title}</b></Link>
              <small>{f.customer}{name !== 'Today' ? `, ${fmtDate(f.date)}` : ''}</small>
              {f.note && <small className="note">{f.note}</small>}
              {next?.id === f.id ? (
                <div className="fu-next">
                  <DateInput id={`nx-${f.id}`} value={next.date} onChange={(v) => setNext({ ...next, date: v })} />
                  <input aria-label="About" placeholder="About (optional)" value={next.note} onChange={(e) => setNext({ ...next, note: e.target.value })} />
                  <span><button className="btn primary" disabled={!next.date} onClick={() => done(f, { date: next.date, note: next.note })}>Save</button> <button className="linkbtn" onClick={() => setNext(null)}>Cancel</button></span>
                </div>
              ) : (
                <span className="fu-act"><button className="btn" onClick={() => done(f)}>Done</button>{f.kind !== 'visa' && <button className="linkbtn" onClick={() => setNext({ id: f.id, date: plus(3), note: '' })}>Done, and next…</button>}</span>
              )}
            </li>))}
          </ul></section>))}
      <Link className="linkbtn" href="/crm?followup=week">All follow-ups</Link>
      {passports.length > 0 && <>
        <h2 style={{ marginTop: 18 }}>Passports to check</h2>
        <ul>{passports.map((x) => <li key={x.id + x.text}><Link href={`/bookings/${x.id}`}><b>{x.ref}</b></Link><small className={x.level === 'expired' ? 'late' : ''}>departs {fmtDate(x.depart)}</small><small className="note">{x.text}</small></li>)}</ul>
      </>}
    </aside>
  );
}
