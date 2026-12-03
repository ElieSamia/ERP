'use client';
import Link from 'next/link';
import { useState } from 'react';
import { api } from '@/lib/client';
import { fmtDate, money, r2, todayISO } from '@/lib/constants';
import type { OpenDoc, Recon } from '@/lib/recon';
import { DateInput } from './DateInput';
import { Modal } from './Modal';
import { useToast } from './Toast';

type Sides = { invoices: OpenDoc[]; bills: OpenDoc[]; theyOwe: number; weOwe: number; net: number; recons: Recon[]; otherCurrency: number };

/**
 * An agency that buys from us and sells to us: what they owe, what we owe, the net, and reconciliation of the two.
 * Administrators can also merge a separate supplier record of the same company into this agency.
 */
export function BothSidesPanel({ contactId, name, suppliers, isAdmin, initial }: { contactId: string; name: string; suppliers: { id: string; name: string }[]; isAdmin: boolean; initial: Sides }) {
  const [s, setS] = useState<Sides | null>(initial);
  const [rec, setRec] = useState<null | { date: string; inv: Set<string>; bil: Set<string>; amount: string; notes: string }>(null);
  const [merge, setMerge] = useState<string>('');
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const load = () => api<Sides>(`/api/recons?partnerId=${contactId}`).then(setS).catch((e) => toast((e as Error).message, 'err'));
  if (!s) return <section className="sheet"><p className="muted">Loading both sides…</p></section>;
  const pick = (set: Set<string>, id: string) => { const n = new Set(set); if (n.has(id)) n.delete(id); else n.add(id); return n; };
  const selInv = rec ? s.invoices.filter((x) => rec.inv.has(x.id)).reduce((t, x) => t + x.balance, 0) : 0;
  const selBil = rec ? s.bills.filter((x) => rec.bil.has(x.id)).reduce((t, x) => t + x.balance, 0) : 0;
  const max = r2(Math.min(selInv, selBil));
  const run = async (fn: () => Promise<unknown>, msg: string) => { setBusy(true); try { await fn(); toast(msg); await load(); return true; } catch (e) { toast((e as Error).message, 'err'); return false; } finally { setBusy(false); } };
  return (
    <section className="sheet" style={{ marginTop: 16 }}>
      <div className="cp" style={{ marginBottom: 8 }}><h2 style={{ margin: 0 }}>Both sides with {name}</h2>
        <div className="cp-actions">{s.invoices.length > 0 && s.bills.length > 0 && <button className="btn primary" onClick={() => setRec({ date: todayISO(), inv: new Set(s.invoices.map((x) => x.id)), bil: new Set(s.bills.map((x) => x.id)), amount: '', notes: '' })}>Reconcile…</button>}</div></div>
      <div className="kpis">
        <div className="kpi"><span>They owe us</span><b>{money(s.theyOwe)}</b><span className="muted">{s.invoices.length} open invoice{s.invoices.length === 1 ? '' : 's'}</span></div>
        <div className="kpi"><span>We owe them</span><b>{money(s.weOwe)}</b><span className="muted">{s.bills.length} open bill{s.bills.length === 1 ? '' : 's'}</span></div>
        <div className="kpi"><span>{s.net >= 0 ? 'Net: they owe us' : 'Net: we owe them'}</span><b>{money(Math.abs(s.net))}</b></div>
      </div>
      {s.otherCurrency > 0 && <p className="hint">{s.otherCurrency} open invoice{s.otherCurrency === 1 ? ' is' : 's are'} in another currency and aren’t included here.</p>}
      <div className="grid2" style={{ marginTop: 10 }}>
        <div><h3 className="sub3">Their open invoices</h3><ul className="hl">{s.invoices.map((x) => <li key={x.id}><Link href={`/invoicing/${x.id}`}><b>{x.ref}</b></Link><span>{fmtDate(x.date)}</span><span>{money(x.balance)}{x.currency !== 'USD' && ` (${money(x.balanceCur, x.currency)} at ${x.rate.toLocaleString('en-US')})`}</span></li>)}{!s.invoices.length && <li className="muted">None</li>}</ul></div>
        <div><h3 className="sub3">Their open bills</h3><ul className="hl">{s.bills.map((x) => <li key={x.id}><Link href={`/purchasing/${x.id}`}><b>{x.ref}</b></Link><span>{fmtDate(x.date)}</span><span>{money(x.balance)}</span></li>)}{!s.bills.length && <li className="muted">None</li>}</ul></div>
      </div>
      {s.recons.length > 0 && <>
        <h3 className="sub3">Reconciliations</h3>
        <ul className="hl">{s.recons.map((r) => (
          <li key={r.id}><a href={`/print/recon/${r.id}`} target="_blank" rel="noopener"><b>{r.number}</b></a><span>{fmtDate(r.date)}</span><span className={r.cancelled ? 'late' : ''}>{money(r.amount)}{r.cancelled ? `, cancelled: ${r.cancelled.reason}` : ''}</span>
            <small>{r.invoices.map((x) => x.ref).join(', ')} against {r.bills.map((x) => x.ref).join(', ')}</small>
            {!r.cancelled && <button className="linkbtn" disabled={busy} onClick={() => { const reason = window.prompt(`Cancel ${r.number}? The invoices and bills become open again.\n\nReason:`); if (reason && reason.trim().length >= 3) run(() => api(`/api/recons/${r.id}/cancel`, 'POST', { reason: reason.trim() }), 'Reconciliation cancelled.'); }}>Cancel</button>}</li>))}</ul>
      </>}
      <p className="hint">Invoices stay in Receivable and bills in Payable, each with its own entries. A reconciliation settles them against each other in one entry; only the difference is then paid or collected.</p>
      {isAdmin && suppliers.length > 0 && <div className="addrow">
        <select className="sel" aria-label="Supplier record to merge" value={merge} onChange={(e) => setMerge(e.target.value)}><option value="">Same company entered as a supplier? Choose it to merge…</option>{suppliers.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
        <button className="btn" disabled={!merge || busy} onClick={() => { const sup = suppliers.find((x) => x.id === merge); if (sup && window.confirm(`Merge “${sup.name}” into ${name}? Its orders, bills, payments, products and portal users move here, and the separate supplier record is removed.`)) run(() => api(`/api/contacts/${contactId}/merge`, 'POST', { fromId: merge }), 'Merged.').then((ok) => { if (ok) location.reload(); }); }}>Merge into this agency</button>
      </div>}
      {rec && (
        <Modal title={`Reconcile with ${name}`} onClose={() => setRec(null)}>
          <p className="hint" style={{ marginTop: 0 }}>Tick the invoices and bills to settle against each other. The smaller total is matched, oldest first. Amounts are in USD; invoices in another currency count at their own rate.</p>
          <div className="grid2">
            <fieldset><legend>Their invoices ({money(selInv)})</legend>{s.invoices.map((x) => <label key={x.id} className="tgl"><input type="checkbox" checked={rec.inv.has(x.id)} onChange={() => setRec({ ...rec, inv: pick(rec.inv, x.id) })} /> {x.ref}, {money(x.balance)}{x.currency !== 'USD' && ` (${money(x.balanceCur, x.currency)})`}</label>)}</fieldset>
            <fieldset><legend>Their bills ({money(selBil)})</legend>{s.bills.map((x) => <label key={x.id} className="tgl"><input type="checkbox" checked={rec.bil.has(x.id)} onChange={() => setRec({ ...rec, bil: pick(rec.bil, x.id) })} /> {x.ref}, {money(x.balance)}</label>)}</fieldset>
          </div>
          <div className="grid" style={{ marginTop: 10 }}>
            <label className="fld" htmlFor="rc-d"><span>Date</span><DateInput id="rc-d" value={rec.date} onChange={(v) => setRec({ ...rec, date: v })} /></label>
            <label className="fld" htmlFor="rc-a"><span>Amount (up to {money(max)})</span><input id="rc-a" type="number" min={0} step="0.01" placeholder={String(max)} value={rec.amount} onChange={(e) => setRec({ ...rec, amount: e.target.value })} /></label>
            <label className="fld wide" htmlFor="rc-n"><span>Notes (optional)</span><input id="rc-n" value={rec.notes} onChange={(e) => setRec({ ...rec, notes: e.target.value })} /></label>
          </div>
          <p>After this: {selInv - max > 0.004 ? <>they still owe <b>{money(r2(selInv - max))}</b></> : selBil - max > 0.004 ? <>we still owe <b>{money(r2(selBil - max))}</b></> : 'nothing is left on the chosen documents'}.</p>
          <div className="dlg-actions"><button className="btn" onClick={() => setRec(null)}>Cancel</button>
            <button className="btn primary" disabled={busy || max <= 0} onClick={async () => { if (await run(() => api('/api/recons', 'POST', { partnerId: contactId, date: rec.date, invoiceIds: [...rec.inv], billIds: [...rec.bil], amount: rec.amount ? Number(rec.amount) : undefined, notes: rec.notes }), 'Reconciled.')) setRec(null); }}>Reconcile {money(rec.amount ? Number(rec.amount) : max)}</button></div>
        </Modal>
      )}
    </section>
  );
}
