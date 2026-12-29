'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { SERVICE_TYPES, fmtDate, label, money } from '@/lib/constants';
import {
  CONTRACT_BADGE, CONTRACT_STATES, EMPTY_PRICE, MEALS, RATE_PER, SUPP_PER, statusNow,
  type Contract, type PriceResult, type RateLine, type SeasonPrice,
} from '@/lib/contracts';
import type { Option } from '@/lib/types';
import { DateInput } from './DateInput';
import { SelectField, TextArea, TextField } from './Fields';
import { ActivityPanel } from './ActivityPanel';
import { Modal } from './Modal';
import { useToast } from './Toast';

type Draft = Omit<Contract, 'id' | 'ref' | 'providerName' | 'version' | 'previousId' | 'docs' | 'createdAt' | 'updatedAt' | 'updatedBy'>;
const uid = () => Math.random().toString(36).slice(2, 12);
const EMPTY: Draft = {
  name: '', providerId: '', providerRef: '', destination: '', currency: 'USD', fxRate: 1, travelFrom: '', travelTo: '', bookFrom: '', bookTo: '', markets: '',
  basis: 'net', commissionPct: 0, taxesNote: '', seasons: [], blackouts: [], childBands: [{ from: 0, to: 1.99, pct: 0 }, { from: 2, to: 11.99, pct: 50 }],
  freeCancelDays: 21, cancelText: '', depositPct: 0, balanceDays: 14, creditDays: null, lines: [], status: 'draft', notes: '',
};
const pick = (c: Contract): Draft => {
  const { id, ref, providerName, version, previousId, docs, createdAt, updatedAt, updatedBy, ...d } = c;
  void id; void ref; void providerName; void version; void previousId; void docs; void createdAt; void updatedAt; void updatedBy;
  return d;
};
/** Which prices a line needs, from how it is priced. */
const COLS: Record<RateLine['per'], [keyof SeasonPrice, string][]> = {
  'room-night': [['sgl', 'Single'], ['dbl', 'Double'], ['tpl', 'Triple'], ['child', 'Child']],
  'person-night': [['adult', 'Adult'], ['child', 'Child']], person: [['adult', 'Adult'], ['child', 'Child']],
  'unit-night': [['unit', 'Unit']], unit: [['unit', 'Unit']],
};
async function call<T>(url: string, method: string, body?: unknown, form?: FormData): Promise<T> {
  const r = await fetch(url, { method, headers: form ? undefined : { 'Content-Type': 'application/json' }, body: form ?? (body !== undefined ? JSON.stringify(body) : undefined) });
  const d = await r.json().catch(() => ({}));
  if (r.status === 401) { window.location.reload(); throw new Error('Sign in again.'); }
  if (!r.ok) throw new Error((d as { error?: string }).error || 'Something went wrong. Try again.');
  return d as T;
}
const numOrNull = (v: string) => (v === '' ? null : Number(v));

/**
 * One provider contract: header and terms, seasons, rate lines with a price per season, supplements, child
 * bands, cancellation and payment, documents, and a quick price test. Prices here only suggest: a booking
 * line priced from the contract keeps its own copy and stays editable.
 */
export function ContractEditor({ initial, suppliers, bookings = [], readOnly }: { initial?: Contract; suppliers: Option[]; bookings?: { id: string; ref: string; status: string; contactName: string; departDate: string }[]; readOnly: boolean }) {
  const router = useRouter();
  const toast = useToast();
  const [c, setC] = useState<Contract | undefined>(initial);
  const [saved, setSaved] = useState<Draft>(initial ? pick(initial) : EMPTY);
  const [f, setF] = useState<Draft>(initial ? pick(initial) : EMPTY);
  const [busy, setBusy] = useState(false);
  const [tick, setTick] = useState(0);
  const [copy, setCopy] = useState<{ years: number; pct: number; name: string } | null>(null);
  const dirty = JSON.stringify(f) !== JSON.stringify(saved);
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setF({ ...f, [k]: v });
  const ro = readOnly;
  const fail = (e: unknown) => toast((e as Error).message, 'err');
  function apply(r: Contract) { setC(r); setSaved(pick(r)); setF(pick(r)); setTick((x) => x + 1); }

  async function save() {
    setBusy(true);
    try {
      if (c) { apply(await call<Contract>(`/api/contracts/${c.id}`, 'PATCH', f)); toast('Contract saved.'); router.refresh(); }
      else { const r = await call<Contract>('/api/contracts', 'POST', f); toast(`Contract ${r.ref} created.`); router.push(`/contracts/${r.id}`); router.refresh(); }
    } catch (e) { fail(e); } finally { setBusy(false); }
  }
  async function remove() {
    if (!c || !window.confirm(`Delete ${c.ref} ${c.name}?`)) return;
    try { await call(`/api/contracts/${c.id}`, 'DELETE'); toast('Contract deleted.'); router.push('/contracts'); router.refresh(); } catch (e) { fail(e); }
  }
  async function doCopy() {
    if (!c || !copy) return;
    try { const r = await call<Contract>(`/api/contracts/${c.id}/copy`, 'POST', copy); setCopy(null); toast(`${r.ref} created as a draft.`); router.push(`/contracts/${r.id}`); router.refresh(); } catch (e) { fail(e); }
  }
  async function upload(path: string, file: File, ok: string) {
    if (!c) return;
    const form = new FormData(); form.append('file', file, file.name);
    setBusy(true);
    try { apply(await call<Contract>(`/api/contracts/${c.id}/${path}`, 'POST', undefined, form)); toast(ok); } catch (e) { fail(e); } finally { setBusy(false); }
  }

  /* seasons and lines */
  const setSeason = (i: number, p: Partial<Draft['seasons'][number]>) => set('seasons', f.seasons.map((s, j) => (j === i ? { ...s, ...p } : s)));
  const setLine = (lid: string, p: Partial<RateLine>) => set('lines', f.lines.map((l) => (l.id === lid ? { ...l, ...p } : l)));
  const setPrice = (l: RateLine, sid: string, k: keyof SeasonPrice, v: string) => setLine(l.id, { prices: { ...l.prices, [sid]: { ...EMPTY_PRICE, ...(l.prices[sid] ?? {}), [k]: numOrNull(v) } } });
  const addLine = () => set('lines', [...f.lines, { id: uid(), type: 'hotel', name: '', meal: 'BB', per: 'room-night', minNights: 0, prices: {}, supplements: [], notes: '' }]);
  const status = c ? statusNow({ status: f.status, travelTo: f.travelTo }) : f.status;
  const supplierOpts: [string, string][] = [['', 'Choose…'], ...suppliers.map((s) => [s.id, s.name] as [string, string])];

  return (
    <>
      <div className="cp">
        <div className="crumbs"><Link className="crumb" href="/contracts">Contracts</Link><span className="sep">/</span><span>{c ? `${c.ref} ${c.name}` : 'New contract'}</span></div>
        <div className="cp-actions">
          {dirty && <span className="dirty">Unsaved changes</span>}
          {!ro && <button className="btn primary" onClick={save} disabled={busy || (!!c && !dirty)}>{busy ? 'Saving…' : 'Save'}</button>}
          {!c && <Link className="btn" href="/contracts">Cancel</Link>}
          {c && !ro && <button className="btn" disabled={dirty} title={dirty ? 'Save first' : ''} onClick={() => setCopy({ years: 1, pct: 0, name: '' })}>Copy and renew</button>}
          {c && <a className="btn" href={`/api/contracts/${c.id}/export`}>Export to Excel</a>}
          {c && !ro && <label className="btn" title={dirty ? 'Save first' : 'Replaces seasons, rates, supplements and child bands'}>Import from Excel<input type="file" accept=".xlsx" hidden disabled={dirty || busy} onChange={(e) => { const x = e.target.files?.[0]; e.target.value = ''; if (x && window.confirm('Replace this contract’s seasons, rates, supplements and child bands with the file’s?')) upload('import', x, 'Rates imported.'); }} /></label>}
          {c && !ro && !bookings.length && <button className="btn ghost" onClick={remove}>Delete</button>}
        </div>
        {c && <div className="cp-tools"><span className={`badge ${CONTRACT_BADGE[status]}`}>{label(CONTRACT_STATES, status)}</span><span className="muted">Version {c.version}{c.previousId && <> · <Link className="link" href={`/contracts/${c.previousId}`}>previous version</Link></>} · prices here only suggest: each booking keeps its own copy and stays editable</span></div>}
      </div>
      {copy && <Modal title="Copy and renew" onClose={() => setCopy(null)}>
        <p className="muted" style={{ marginTop: 0 }}>A new draft contract with the dates moved and the prices changed. This one stays as it is, with its bookings.</p>
        <div className="grid">
          <label className="fld"><span>Move dates by (years)</span><input type="number" min={0} max={5} value={copy.years} onChange={(e) => setCopy({ ...copy, years: Number(e.target.value) })} /></label>
          <label className="fld"><span>Change prices by (%)</span><input type="number" step="0.5" value={copy.pct} onChange={(e) => setCopy({ ...copy, pct: Number(e.target.value) })} /></label>
          <label className="fld wide"><span>Name of the new contract (optional)</span><input value={copy.name} onChange={(e) => setCopy({ ...copy, name: e.target.value })} /></label>
        </div>
        <div className="dlg-actions"><button className="btn" onClick={() => setCopy(null)}>Cancel</button><button className="btn primary" onClick={doCopy}>Create the copy</button></div>
      </Modal>}
      <div className="recpage">
        <div className="recmain">
          <section className="sheet">
            <h2>Contract</h2>
            <div className="grid">
              <TextField id="ct-name" label="Name" placeholder="DMC Turkey, Istanbul hotels, summer 2027" value={f.name} disabled={ro} onChange={(v) => set('name', v)} />
              <SelectField id="ct-prov" label="Provider or DMC" value={f.providerId} options={supplierOpts} disabled={ro} onChange={(v) => set('providerId', v)} />
              <TextField id="ct-pref" label="Provider’s reference (optional)" value={f.providerRef} disabled={ro} onChange={(v) => set('providerRef', v)} />
              <TextField id="ct-dest" label="Destination (city or country)" value={f.destination} disabled={ro} onChange={(v) => set('destination', v)} />
              <SelectField id="ct-status" label="Status" value={f.status} options={CONTRACT_STATES.filter(([k]) => k !== 'expired')} disabled={ro} onChange={(v) => set('status', v as Draft['status'])} />
              <TextField id="ct-mkt" label="Markets (optional): nationalities or residence it applies to" value={f.markets} disabled={ro} onChange={(v) => set('markets', v)} />
              <TextField id="ct-tf" label="Travel from" type="date" value={f.travelFrom} disabled={ro} onChange={(v) => set('travelFrom', v)} />
              <TextField id="ct-tt" label="Travel until" type="date" value={f.travelTo} min={f.travelFrom} disabled={ro} onChange={(v) => set('travelTo', v)} />
              <TextField id="ct-bf" label="Book from (optional)" type="date" value={f.bookFrom} disabled={ro} onChange={(v) => set('bookFrom', v)} />
              <TextField id="ct-bt" label="Book until (optional)" type="date" value={f.bookTo} min={f.bookFrom} disabled={ro} onChange={(v) => set('bookTo', v)} />
              <TextField id="ct-cur" label="Currency" value={f.currency} disabled={ro} onChange={(v) => set('currency', v.toUpperCase().slice(0, 3))} />
              <label className="fld"><span>USD for 1 {f.currency || 'unit'} (used when pricing; editable per booking)</span><input type="number" min={0} step="0.0001" value={f.fxRate} disabled={ro || f.currency === 'USD'} onChange={(e) => set('fxRate', Number(e.target.value))} /></label>
              <SelectField id="ct-basis" label="Rates are" value={f.basis} options={[['net', 'Net (you add your margin)'], ['gross', 'Gross, with your commission']]} disabled={ro} onChange={(v) => set('basis', v as Draft['basis'])} />
              {f.basis === 'gross' && <label className="fld"><span>Your commission (%)</span><input type="number" min={0} max={100} step="0.5" value={f.commissionPct} disabled={ro} onChange={(e) => set('commissionPct', Number(e.target.value))} /></label>}
              <TextField id="ct-tax" label="Taxes (optional): included, or paid locally" value={f.taxesNote} disabled={ro} onChange={(v) => set('taxesNote', v)} />
            </div>
          </section>

          <section className="sheet">
            <h2>Seasons</h2>
            <p className="hint" style={{ marginTop: 0 }}>Each season is a date range with its own prices. The same name can be used twice (two High periods). Stays across seasons are priced night by night.</p>
            {f.seasons.length ? <div className="table-wrap"><table className="lines">
              <thead><tr><th>Season</th><th>From</th><th>To</th>{!ro && <th><span className="sr">Remove</span></th>}</tr></thead>
              <tbody>{f.seasons.map((s, i) => <tr key={s.id || i}>
                <td><input aria-label="Season name" value={s.name} disabled={ro} onChange={(e) => setSeason(i, { name: e.target.value })} /></td>
                <td><DateInput aria-label="Season start" value={s.from} disabled={ro} onChange={(v) => setSeason(i, { from: v })} /></td>
                <td><DateInput aria-label="Season end" value={s.to} min={s.from || undefined} disabled={ro} onChange={(v) => setSeason(i, { to: v })} /></td>
                {!ro && <td><button className="icon-btn" aria-label={`Remove ${s.name || 'season'}`} onClick={() => set('seasons', f.seasons.filter((_, j) => j !== i))}>×</button></td>}
              </tr>)}</tbody></table></div> : <div className="empty">No seasons yet.</div>}
            {!ro && <div className="addrow"><button className="btn" onClick={() => set('seasons', [...f.seasons, { id: uid(), name: f.seasons.length ? '' : 'Low', from: '', to: '' }])}>Add season</button>
              <button className="btn ghost" onClick={() => set('blackouts', [...f.blackouts, { from: '', to: '', note: '' }])}>Add blackout dates</button></div>}
            {f.blackouts.length > 0 && <div className="table-wrap" style={{ marginTop: 8 }}><table className="lines"><thead><tr><th>Blackout from</th><th>To</th><th>Note</th>{!ro && <th />}</tr></thead>
              <tbody>{f.blackouts.map((b, i) => <tr key={i}>
                <td><DateInput aria-label="Blackout start" value={b.from} disabled={ro} onChange={(v) => set('blackouts', f.blackouts.map((x, j) => (j === i ? { ...x, from: v } : x)))} /></td>
                <td><DateInput aria-label="Blackout end" value={b.to} disabled={ro} onChange={(v) => set('blackouts', f.blackouts.map((x, j) => (j === i ? { ...x, to: v } : x)))} /></td>
                <td><input aria-label="Blackout note" value={b.note} disabled={ro} onChange={(e) => set('blackouts', f.blackouts.map((x, j) => (j === i ? { ...x, note: e.target.value } : x)))} /></td>
                {!ro && <td><button className="icon-btn" aria-label="Remove blackout" onClick={() => set('blackouts', f.blackouts.filter((_, j) => j !== i))}>×</button></td>}
              </tr>)}</tbody></table></div>}
          </section>

          <section className="sheet">
            <h2>Rate lines</h2>
            <p className="hint" style={{ marginTop: 0 }}>One line per room type and meal plan, vehicle, tour or package, with its net {f.basis === 'gross' ? '(gross)' : ''} price for each season, in {f.currency || 'the contract currency'}. Leave a price empty when it isn’t sold.</p>
            {f.lines.map((l) => (
              <div key={l.id} className="vcard" style={{ marginBottom: 12 }}>
                <div className="grid">
                  <SelectField id={`ln-t-${l.id}`} label="Service" value={l.type} options={SERVICE_TYPES} disabled={ro} onChange={(v) => setLine(l.id, { type: v as RateLine['type'] })} />
                  <TextField id={`ln-n-${l.id}`} label="Name (room type, vehicle, tour…)" value={l.name} disabled={ro} onChange={(v) => setLine(l.id, { name: v })} />
                  {l.type === 'hotel' || l.type === 'package' ? <SelectField id={`ln-m-${l.id}`} label="Meal plan" value={l.meal} options={MEALS} disabled={ro} onChange={(v) => setLine(l.id, { meal: v })} /> : null}
                  <SelectField id={`ln-p-${l.id}`} label="Priced per" value={l.per} options={RATE_PER} disabled={ro} onChange={(v) => setLine(l.id, { per: v as RateLine['per'] })} />
                  {(l.per.endsWith('night')) && <label className="fld"><span>Minimum nights</span><input type="number" min={0} value={l.minNights} disabled={ro} onChange={(e) => setLine(l.id, { minNights: Number(e.target.value) })} /></label>}
                </div>
                {f.seasons.length ? <div className="table-wrap"><table className="lines">
                  <thead><tr><th>Season</th>{COLS[l.per].map(([, h]) => <th key={h} className="num">{h}</th>)}</tr></thead>
                  <tbody>{f.seasons.map((s) => <tr key={s.id}><td>{s.name || 'Season'} <span className="muted" style={{ fontSize: 12.5 }}>{s.from ? fmtDate(s.from) : ''}{s.to ? ` – ${fmtDate(s.to)}` : ''}</span></td>
                    {COLS[l.per].map(([k, h]) => <td key={k} className="num"><input className="w-num" type="number" min={0} step="0.01" aria-label={`${s.name} ${h}`} value={l.prices[s.id]?.[k] ?? ''} disabled={ro} onChange={(e) => setPrice(l, s.id, k, e.target.value)} /></td>)}
                  </tr>)}</tbody></table></div> : <p className="muted">Add seasons first, then their prices.</p>}
                {l.per === 'room-night' && <p className="hint">Child: a price per child per night, or leave it empty and the child bands below price children as a share of one adult (half the double).</p>}
                <h3 style={{ fontSize: 14, margin: '10px 0 4px' }}>Supplements and extras</h3>
                {l.supplements.length > 0 && <div className="table-wrap"><table className="lines"><thead><tr><th>Name</th><th className="num">Amount</th><th>Per</th><th>Mandatory</th><th>From</th><th>To</th>{!ro && <th />}</tr></thead>
                  <tbody>{l.supplements.map((s) => { const up = (p: Partial<typeof s>) => setLine(l.id, { supplements: l.supplements.map((x) => (x.id === s.id ? { ...x, ...p } : x)) }); return <tr key={s.id}>
                    <td><input aria-label="Supplement name" value={s.name} disabled={ro} onChange={(e) => up({ name: e.target.value })} /></td>
                    <td className="num"><input className="w-num" type="number" step="0.01" aria-label="Supplement amount" value={s.amount} disabled={ro} onChange={(e) => up({ amount: Number(e.target.value) })} /></td>
                    <td><select aria-label="Supplement per" value={s.per} disabled={ro} onChange={(e) => up({ per: e.target.value as typeof s.per })}>{SUPP_PER.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></td>
                    <td><input type="checkbox" aria-label="Mandatory" checked={s.mandatory} disabled={ro} onChange={(e) => up({ mandatory: e.target.checked })} /></td>
                    <td><DateInput aria-label="Supplement from" value={s.from} disabled={ro} onChange={(v) => up({ from: v })} /></td>
                    <td><DateInput aria-label="Supplement to" value={s.to} disabled={ro} onChange={(v) => up({ to: v })} /></td>
                    {!ro && <td><button className="icon-btn" aria-label="Remove supplement" onClick={() => setLine(l.id, { supplements: l.supplements.filter((x) => x.id !== s.id) })}>×</button></td>}
                  </tr>; })}</tbody></table></div>}
                {!ro && <div className="addrow">
                  <button className="btn ghost" onClick={() => setLine(l.id, { supplements: [...l.supplements, { id: uid(), name: '', amount: 0, per: 'night', mandatory: false, from: '', to: '' }] })}>Add supplement</button>
                  <button className="btn ghost" onClick={() => set('lines', [...f.lines, { ...l, id: uid(), name: `${l.name} (copy)`, supplements: l.supplements.map((s) => ({ ...s, id: uid() })) }])}>Duplicate line</button>
                  <button className="btn ghost" onClick={() => window.confirm(`Remove ${l.name || 'this line'}?`) && set('lines', f.lines.filter((x) => x.id !== l.id))}>Remove line</button>
                </div>}
              </div>
            ))}
            {!f.lines.length && <div className="empty">No rate lines yet.</div>}
            {!ro && <div className="addrow"><button className="btn" onClick={addLine}>Add rate line</button></div>}
          </section>

          <section className="sheet">
            <h2>Children</h2>
            <p className="hint" style={{ marginTop: 0 }}>Age bands as a share of one adult’s price: 0% free, 50% half, 100% a full adult. Ages outside every band are priced as adults.</p>
            {f.childBands.map((b, i) => <div key={i} className="grid" style={{ alignItems: 'end' }}>
              <label className="fld"><span>From age</span><input type="number" min={0} max={17} step="0.01" value={b.from} disabled={ro} onChange={(e) => set('childBands', f.childBands.map((x, j) => (j === i ? { ...x, from: Number(e.target.value) } : x)))} /></label>
              <label className="fld"><span>To age</span><input type="number" min={0} max={17.99} step="0.01" value={b.to} disabled={ro} onChange={(e) => set('childBands', f.childBands.map((x, j) => (j === i ? { ...x, to: Number(e.target.value) } : x)))} /></label>
              <label className="fld"><span>% of an adult</span><input type="number" min={0} max={100} value={b.pct} disabled={ro} onChange={(e) => set('childBands', f.childBands.map((x, j) => (j === i ? { ...x, pct: Number(e.target.value) } : x)))} /></label>
              {!ro && <button className="btn ghost" onClick={() => set('childBands', f.childBands.filter((_, j) => j !== i))}>Remove</button>}
            </div>)}
            {!ro && <div className="addrow"><button className="btn ghost" onClick={() => set('childBands', [...f.childBands, { from: 0, to: 0, pct: 0 }])}>Add age band</button></div>}
          </section>

          <section className="sheet">
            <h2>Cancellation and payment</h2>
            <div className="grid">
              <label className="fld"><span>Free cancellation until (days before arrival)</span><input type="number" min={0} value={f.freeCancelDays ?? ''} disabled={ro || f.freeCancelDays == null} onChange={(e) => set('freeCancelDays', numOrNull(e.target.value))} /></label>
              <label className="chk" style={{ alignSelf: 'end' }}><input type="checkbox" checked={f.freeCancelDays == null} disabled={ro} onChange={(e) => set('freeCancelDays', e.target.checked ? null : 21)} />Non-refundable</label>
              <TextArea id="ct-canc" label="Cancellation terms as written in the contract (charges after the free period, no-show)" value={f.cancelText} disabled={ro} onChange={(v) => set('cancelText', v)} />
              <label className="fld"><span>Deposit at confirmation (%)</span><input type="number" min={0} max={100} value={f.depositPct} disabled={ro} onChange={(e) => set('depositPct', Number(e.target.value))} /></label>
              <SelectField id="ct-paymode" label="Balance to the provider" value={f.balanceDays != null ? 'before' : f.creditDays != null ? 'after' : 'none'} disabled={ro}
                options={[['before', 'Days before arrival'], ['after', 'Credit days after the service'], ['none', 'Not set']]}
                onChange={(v) => setF({ ...f, balanceDays: v === 'before' ? (f.balanceDays ?? 14) : null, creditDays: v === 'after' ? (f.creditDays ?? 30) : null })} />
              {f.balanceDays != null && <label className="fld"><span>Days before arrival</span><input type="number" min={0} value={f.balanceDays} disabled={ro} onChange={(e) => set('balanceDays', Number(e.target.value))} /></label>}
              {f.creditDays != null && <label className="fld"><span>Credit days after the service</span><input type="number" min={0} value={f.creditDays} disabled={ro} onChange={(e) => set('creditDays', Number(e.target.value))} /></label>}
            </div>
            <p className="hint">Each booking priced from this contract gets its own free-cancellation deadline and supplier payment date from these terms, in the calendar. Both can be changed on the booking.</p>
          </section>

          <section className="sheet">
            <h2>Notes</h2>
            <TextArea id="ct-notes" label="Internal notes" rows={4} value={f.notes} disabled={ro} onChange={(v) => set('notes', v)} />
          </section>

          {c && <PriceTest c={c} dirty={dirty} />}

          {c && <section className="sheet">
            <h2>Documents</h2>
            {c.docs.length ? <ul className="plain">{c.docs.map((d) => <li key={d.id}><a className="link" href={`/api/contracts/${c.id}/docs/${d.id}`} target="_blank" rel="noreferrer">{d.name}</a> <span className="muted">· {d.by}</span>
              {!ro && <button className="btn ghost" style={{ marginLeft: 8 }} onClick={async () => { if (!window.confirm(`Remove ${d.name}?`)) return; try { apply(await call<Contract>(`/api/contracts/${c.id}/docs/${d.id}`, 'DELETE')); } catch (e) { fail(e); } }}>Remove</button>}</li>)}</ul> : <p className="muted" style={{ marginTop: 0 }}>The signed contract, amendments, the provider’s rate sheet.</p>}
            {!ro && <label className="btn">Upload a document<input type="file" hidden onChange={(e) => { const x = e.target.files?.[0]; e.target.value = ''; if (x) upload('docs', x, 'Document added.'); }} /></label>}
          </section>}

          {c && <section className="sheet">
            <h2>Bookings priced from this contract</h2>
            {bookings.length ? <div className="table-wrap"><table><thead><tr><th>Booking</th><th>Client</th><th>Departure</th><th>Status</th></tr></thead>
              <tbody>{bookings.map((b) => <tr key={b.id}><td><Link className="link" href={`/bookings/${b.id}`}>{b.ref}</Link></td><td>{b.contactName}</td><td>{b.departDate ? fmtDate(b.departDate) : ''}</td><td>{b.status}</td></tr>)}</tbody></table></div>
              : <p className="muted" style={{ margin: 0 }}>None yet. On a booking, use “Add from contract”.</p>}
          </section>}
        </div>
        {c ? <ActivityPanel model="contract" id={c.id} refreshKey={tick} /> : <aside className="chatter"><h3>Activity</h3><p className="muted" style={{ margin: 0 }}>Nothing is saved until you select Save.</p></aside>}
      </div>
    </>
  );
}

/** Try a price before selling: a line, dates and travellers → the night-by-night net, deadlines and warnings. */
function PriceTest({ c, dirty }: { c: Contract; dirty: boolean }) {
  const toast = useToast();
  const [q, setQ] = useState({ lineId: c.lines[0]?.id ?? '', from: '', to: '', adults: 2, ages: '', units: 1 });
  const [r, setR] = useState<PriceResult | null>(null);
  async function run() {
    try {
      setR(await call<PriceResult>(`/api/contracts/${c.id}/price`, 'POST', { lineId: q.lineId, from: q.from, to: q.to, adults: q.adults, units: q.units, childAges: q.ages.split(/[,\s]+/).filter(Boolean).map(Number) }));
    } catch (e) { toast((e as Error).message, 'err'); }
  }
  const line = c.lines.find((l) => l.id === q.lineId);
  return (
    <section className="sheet">
      <h2>Try a price</h2>
      {dirty && <p className="hint" style={{ marginTop: 0 }}>Uses the saved contract: save first to try your changes.</p>}
      <div className="grid">
        <label className="fld wide"><span>Rate line</span><select value={q.lineId} onChange={(e) => setQ({ ...q, lineId: e.target.value })}>{c.lines.map((l) => <option key={l.id} value={l.id}>{l.name}{l.meal ? ` · ${l.meal}` : ''} ({label(RATE_PER, l.per)})</option>)}</select></label>
        <label className="fld"><span>{line?.per.endsWith('night') ? 'Arrival' : 'Date'}</span><DateInput value={q.from} onChange={(v) => setQ({ ...q, from: v })} /></label>
        {line?.per.endsWith('night') && <label className="fld"><span>Departure</span><DateInput value={q.to} min={q.from || undefined} onChange={(v) => setQ({ ...q, to: v })} /></label>}
        <label className="fld"><span>Adults</span><input type="number" min={0} value={q.adults} onChange={(e) => setQ({ ...q, adults: Number(e.target.value) })} /></label>
        <label className="fld"><span>Children’s ages (comma-separated)</span><input value={q.ages} placeholder="8, 4" onChange={(e) => setQ({ ...q, ages: e.target.value })} /></label>
        {line && (line.per === 'room-night' || line.per.startsWith('unit')) && <label className="fld"><span>{line.per === 'room-night' ? 'Rooms' : 'Units'}</span><input type="number" min={1} value={q.units} onChange={(e) => setQ({ ...q, units: Number(e.target.value) })} /></label>}
      </div>
      <div className="addrow"><button className="btn" onClick={run} disabled={!q.lineId}>Price it</button></div>
      {r && <PriceBreakdown r={r} />}
    </section>
  );
}
export function PriceBreakdown({ r }: { r: PriceResult }) {
  return <div style={{ marginTop: 8 }}>
    {r.errors.map((e) => <p key={e} className="fld-err" style={{ margin: '2px 0' }}>{e}</p>)}
    {r.warnings.map((w) => <p key={w} className="muted" style={{ margin: '2px 0', color: 'var(--warn, #b54708)' }}>⚠ {w}</p>)}
    {r.rows.length > 0 && <table className="lines" style={{ maxWidth: 520 }}><tbody>
      {r.rows.map((x) => <tr key={x.label}><td>{x.label}</td><td className="num">{money(x.amount, r.currency)}</td></tr>)}
      <tr><th>Net</th><th className="num">{money(r.total, r.currency)}{r.currency !== 'USD' && <span className="muted" style={{ fontWeight: 400 }}> = {money(r.costUSD)}</span>}</th></tr>
    </tbody></table>}
    {r.ok && <p className="muted" style={{ margin: '6px 0 0' }}>{r.cancelBy ? `Free cancellation until ${fmtDate(r.cancelBy)}` : 'Non-refundable'}{r.payBy ? ` · pay the provider by ${fmtDate(r.payBy)}` : ''}</p>}
  </div>;
}
