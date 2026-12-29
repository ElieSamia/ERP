'use client';
import { useEffect, useState } from 'react';
import { money } from '@/lib/constants';
import { RATE_PER, type PriceResult, type RatePer } from '@/lib/contracts';
import { label } from '@/lib/constants';
import { DateInput } from './DateInput';
import { Modal } from './Modal';
import { PriceBreakdown } from './ContractEditor';

type CLine = { id: string; type: string; name: string; meal: string; per: RatePer; supplements: { id: string; name: string; amount: number; per: string; mandatory: boolean }[] };
type CItem = { id: string; ref: string; name: string; providerId: string; providerName: string; destination: string; currency: string; fxRate: number; lines: CLine[] };
export type Picked = PriceResult & { contract: { id: string; ref: string; version: number; name: string; providerId: string }; lineId: string; from: string; to: string };

async function call<T>(url: string, method: string, body?: unknown): Promise<T> {
  const r = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: body !== undefined ? JSON.stringify(body) : undefined });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((d as { error?: string }).error || 'Something went wrong. Try again.');
  return d as T;
}

/**
 * Add from contract: choose an active contract and rate line, dates and travellers, see the net night by night with
 * warnings, then add it as a service. What it fills stays editable on the booking.
 */
export function ContractPicker({ from, to, onPick, onClose }: { from: string; to: string; onPick: (p: Picked) => void; onClose: () => void }) {
  const [list, setList] = useState<CItem[] | null>(null);
  const [err, setErr] = useState('');
  const [q, setQ] = useState({ search: '', contractId: '', lineId: '', from, to, adults: 2, ages: '', units: 1, supp: [] as string[], fx: '' });
  const [r, setR] = useState<(PriceResult & { contract: Picked['contract'] }) | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { call<CItem[]>('/api/bookings/contracts', 'GET').then(setList).catch((e) => setErr((e as Error).message)); }, []);
  const c = list?.find((x) => x.id === q.contractId);
  const line = c?.lines.find((l) => l.id === q.lineId);
  const needle = q.search.toLowerCase();
  const shown = (list ?? []).filter((x) => !needle || [x.name, x.providerName, x.destination, ...x.lines.map((l) => l.name)].some((v) => v.toLowerCase().includes(needle)));
  const nightly = line?.per.endsWith('night');
  async function price() {
    setBusy(true); setR(null);
    try {
      setR(await call('/api/bookings/contracts', 'POST', { contractId: q.contractId, lineId: q.lineId, from: q.from, to: nightly ? q.to : '', adults: q.adults, units: q.units, supplementIds: q.supp, childAges: q.ages.split(/[,\s]+/).filter(Boolean).map(Number), ...(q.fx ? { fxRate: Number(q.fx) } : {}) }));
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }
  return (
    <Modal title="Add from contract" onClose={onClose}>
      {err && <p className="fld-err">{err}</p>}
      {!list ? <p className="muted">Loading contracts…</p> : !list.length ? <p className="muted">No active contracts yet. Add them under Contracts.</p> : <>
        <div className="grid">
          <label className="fld wide"><span>Search</span><input value={q.search} placeholder="Hotel, destination or provider" onChange={(e) => setQ({ ...q, search: e.target.value })} /></label>
          <label className="fld wide"><span>Contract</span><select value={q.contractId} onChange={(e) => { setQ({ ...q, contractId: e.target.value, lineId: '', supp: [], fx: '' }); setR(null); }}><option value="">Choose…</option>{shown.map((x) => <option key={x.id} value={x.id}>{x.ref} · {x.providerName} · {x.name}</option>)}</select></label>
          {c && <label className="fld wide"><span>Rate line</span><select value={q.lineId} onChange={(e) => { setQ({ ...q, lineId: e.target.value, supp: [] }); setR(null); }}><option value="">Choose…</option>{c.lines.map((l) => <option key={l.id} value={l.id}>{l.name}{l.meal ? ` · ${l.meal}` : ''} ({label(RATE_PER, l.per)})</option>)}</select></label>}
          {line && <>
            <label className="fld"><span>{nightly ? 'Arrival' : 'Date'}</span><DateInput value={q.from} onChange={(v) => setQ({ ...q, from: v })} /></label>
            {nightly && <label className="fld"><span>Departure</span><DateInput value={q.to} min={q.from || undefined} onChange={(v) => setQ({ ...q, to: v })} /></label>}
            <label className="fld"><span>Adults</span><input type="number" min={0} value={q.adults} onChange={(e) => setQ({ ...q, adults: Number(e.target.value) })} /></label>
            <label className="fld"><span>Children’s ages</span><input value={q.ages} placeholder="8, 4" onChange={(e) => setQ({ ...q, ages: e.target.value })} /></label>
            {(line.per === 'room-night' || line.per.startsWith('unit')) && <label className="fld"><span>{line.per === 'room-night' ? 'Rooms' : 'Units'}</span><input type="number" min={1} value={q.units} onChange={(e) => setQ({ ...q, units: Number(e.target.value) })} /></label>}
            {c && c.currency !== 'USD' && <label className="fld"><span>USD for 1 {c.currency} (contract: {c.fxRate})</span><input type="number" min={0} step="0.0001" value={q.fx} placeholder={String(c.fxRate)} onChange={(e) => setQ({ ...q, fx: e.target.value })} /></label>}
          </>}
        </div>
        {line && line.supplements.filter((s) => !s.mandatory).length > 0 && <div style={{ margin: '6px 0' }}><span className="muted">Extras: </span>{line.supplements.filter((s) => !s.mandatory).map((s) => <label key={s.id} className="chk" style={{ marginRight: 12 }}><input type="checkbox" checked={q.supp.includes(s.id)} onChange={(e) => setQ({ ...q, supp: e.target.checked ? [...q.supp, s.id] : q.supp.filter((x) => x !== s.id) })} />{s.name} ({money(s.amount, c!.currency)})</label>)}</div>}
        {line && <div className="addrow"><button className="btn" disabled={busy || !q.from} onClick={price}>{busy ? 'Pricing…' : 'Price it'}</button></div>}
        {r && <PriceBreakdown r={r} />}
      </>}
      <div className="dlg-actions">
        <button className="btn" onClick={onClose}>Cancel</button>
        <button className="btn primary" disabled={!r?.ok} onClick={() => r && onPick({ ...r, lineId: q.lineId, from: q.from, to: nightly ? q.to : '' })}>Add to the booking</button>
      </div>
      <p className="hint">The service is added with this net as its cost and your usual markup for the client. You can still change the cost, markup, dates and deadlines on the booking.</p>
    </Modal>
  );
}
