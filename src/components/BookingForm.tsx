'use client';
import { DateInput } from './DateInput';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { api } from '@/lib/client';
import {
  BOOKING_STATES, CHANNEL, SERVICE_TYPES, TRIP_TYPES, PO_STATES, PO_BADGE, MARKUP_TYPES, fmtDate, fmtMarkup, label, money, sell, totals, travList, serviceDates, productMarkup, type Pricing, type MarkupType, type Product,
} from '@/lib/constants';
import type { Booking, BookingLine, Option } from '@/lib/types';
import { TextField, SelectField, TextArea } from './Fields';
import { CustomerPicker } from './CustomerPicker';
import { ActivityPanel } from './ActivityPanel';
import { DocumentsPanel } from './DocumentsPanel';
import { Icon } from './Icon';
import { CataloguePicker } from './CataloguePicker';
import { ProviderPanel } from './ProviderPanel';
import { TravellerDetails } from './TravellerDetails';
import type { PaxInput } from '@/lib/travellers';
import { useToast } from './Toast';
import { ContractPicker, type Picked } from './ContractPicker';
import { commissionOf, markupFor, type Terms } from '@/lib/contracts';

type Draft = Omit<Booking, 'id' | 'ref' | 'status' | 'docs'>;
const today = () => new Date().toISOString().slice(0, 10);
const newId = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : String(Date.now() + Math.random()));
const EMPTY: Draft = {
  contactId: '', contactName: '', contactType: 'customer', tripType: 'return', bookingDate: today(), origin: 'BEY', destination: '',
  destinationName: '', departDate: '', returnDate: '', travellers: '', lines: [], tripNotes: '', notes: '',
};
const pick = (b: Booking): Draft => ({
  contactId: b.contactId, contactName: b.contactName, contactType: b.contactType, tripType: b.tripType, bookingDate: b.bookingDate,
  origin: b.origin, destination: b.destination, destinationName: b.destinationName, departDate: b.departDate, returnDate: b.returnDate,
  travellers: b.travellers, lines: b.lines, tripNotes: b.tripNotes, notes: b.notes,
});
const payload = (d: Draft) => {
  const { contactName, contactType, ...rest } = d;
  void contactName; void contactType;
  return rest;
};

function Ticket({ b, booking }: { b: Draft; booking?: Booking }) {
  const t = totals(b.lines);
  const travellers = travList(b.travellers).length;
  const route = b.tripType === 'service' ? (
    <div className="route"><div className="pt">
      <span className="code svc">{[...new Set(b.lines.map((l) => label(SERVICE_TYPES, l.type)))].join(' and ') || 'Service'}</span>
      <span className="sub">{[b.destinationName, serviceDates(b)].filter(Boolean).join(', ') || 'Dates are set on each service'}</span>
    </div></div>
  ) : (
    <div className="route">
      <div className="pt"><span className="code">{b.origin || '···'}</span><span className="sub">Departs {fmtDate(b.departDate)}</span></div>
      <div className="path"><Icon name="plane" size={20} /></div>
      <div className="pt" style={{ textAlign: 'right' }}><span className="code">{b.destination || '···'}</span>
        <span className="sub">{b.destinationName || 'Destination not set'}, {b.tripType === 'oneway' ? 'one way' : `returns ${fmtDate(b.returnDate)}`}</span></div>
    </div>
  );
  return (
    <section className="ticket" aria-label="Trip summary">
      {route}
      <div className="stub">
        <dl>
          <dt>File</dt><dd>{booking?.ref ?? 'New'}</dd>
          <dt>Booked</dt><dd>{fmtDate(b.bookingDate)}</dd>
          <dt>Customer</dt><dd>{b.contactName || 'Not set'}</dd>
          <dt>Channel</dt><dd>{CHANNEL[b.contactType || 'customer']}</dd>
          <dt>Travellers</dt><dd>{travellers}</dd>
        </dl>
        <div className="tt"><span className="muted">Total</span><b>{money(t.total)}</b></div>
      </div>
    </section>
  );
}

export function BookingForm({ initial, suppliers, pricing, pax, costs = true }: { initial?: Booking; suppliers: Option[]; pricing: Pricing; pax?: PaxInput[]; costs?: boolean }) {
  const router = useRouter();
  const toast = useToast();
  const [booking, setBooking] = useState<Booking | undefined>(initial);
  const [saved, setSaved] = useState<Draft>(initial ? pick(initial) : EMPTY);
  const [b, setB] = useState<Draft>(initial ? pick(initial) : EMPTY);
  const [busy, setBusy] = useState(false);
  const [tick, setTick] = useState(0);
  const status = booking?.status ?? 'draft';
  const dirty = JSON.stringify(b) !== JSON.stringify(saved);
  const linesEditable = status === 'draft' || status === 'confirmed';
  const headerEditable = status !== 'cancelled';
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setB({ ...b, [k]: v });
  const channel = CHANNEL[b.contactType || 'customer'];
  const rate = pricing[channel];
  const rateType: MarkupType = pricing.modes?.[channel] ?? 'percent';
  const t = totals(b.lines);
  const supplierOpts: [string, string][] = [['', 'None'], ...suppliers.map((s) => [s.id, s.name] as [string, string])];

  // The client's agreement (tier, own rules): it proposes each new service's markup; the markup stays editable.
  const [terms, setTerms] = useState<Terms | null>(null);
  useEffect(() => {
    if (!b.contactId || b.contactType === 'customer') { setTerms(null); return; }
    let live = true;
    fetch(`/api/bookings/terms?contactId=${b.contactId}`).then((r) => (r.ok ? r.json() : null)).then((t) => live && setTerms(t)).catch(() => null);
    return () => { live = false; };
  }, [b.contactId, b.contactType]);
  const dflt = { markup: rate, markupType: rateType };
  const pub = { markup: pricing.B2C, markupType: (pricing.modes?.B2C ?? 'percent') as MarkupType };
  const b2b = b.contactType !== 'customer';
  const mFor = (type: string, productId?: string, productOwn?: { markup: number; markupType: MarkupType } | null, supplierId?: string) => {
    const m = markupFor(terms, dflt, { type, productId, productOwn, supplierId }, pub);
    return { markup: m.markup, markupType: m.markupType, commissionPct: b2b && m.commissionPct ? m.commissionPct : undefined };
  };
  const [fromContract, setFromContract] = useState(false);
  function addPicked(p: Picked) {
    const m = mFor(p.type, undefined, null, p.contract.providerId);
    set('lines', [...b.lines, {
      id: newId(), type: p.type, desc: p.desc, date: p.from, dateTo: p.to, supplierId: p.contract.providerId, cost: p.costUSD, ...m,
      cancelBy: p.cancelBy, payBy: p.payBy,
      contract: { id: p.contract.id, ref: p.contract.ref, version: p.contract.version, lineId: p.lineId, name: p.contract.name, currency: p.currency, amount: p.total, fxRate: p.fxRate, cost: p.costUSD, breakdown: p.rows.map((x) => `${x.label}: ${money(x.amount, p.currency)}`).join('\n') },
    }]);
    setFromContract(false);
    toast('Added from the contract. Cost, markup, dates and deadlines stay editable; save when ready.');
  }
  function applyResult(r: Booking) { setBooking(r); setSaved(pick(r)); setB(pick(r)); setTick((x) => x + 1); }
  function setLine(id: string, patch: Partial<BookingLine>) { set('lines', b.lines.map((l) => (l.id === id ? { ...l, ...patch } : l))); }
  function addLine() {
    const svc = b.tripType === 'service';
    set('lines', [...b.lines, { id: newId(), type: svc ? 'visa' : 'flight', desc: '', date: b.departDate || '', dateTo: '', supplierId: '', cost: 0, ...mFor(svc ? 'visa' : 'flight') }]);
  }
  const [picker, setPicker] = useState(false);
  function addProduct(p: Product) {
    // Without access to costs the catalogue sends the selling price instead: show it now; the server prices it on save.
    const priced = (p as Product & { prices?: Record<string, number> }).prices?.[channel];
    const m = priced !== undefined ? { markup: priced, markupType: 'amount' as const } : mFor(p.type, p.id, p.pricing === 'channel' ? null : productMarkup(p, channel, pricing), p.supplierId);
    set('lines', [...b.lines, {
      id: newId(), type: p.type, desc: p.desc || p.name, date: b.departDate || '', dateTo: '', supplierId: p.supplierId, cost: p.cost, ...m,
      productId: p.id, ...(p.vat === 'default' ? {} : { vat: Number(p.vat) }), ...(p.pricing === 'channel' ? {} : { fixedMarkup: true }),
    }]);
    setPicker(false);
    toast(`${p.name} added. Check the dates, then save.`);
  }
  async function changeCustomer(id: string, name: string, type: string) {
    const ch = CHANNEL[type] ?? 'B2C';
    const d0 = { markup: pricing[ch], markupType: (pricing.modes?.[ch] ?? 'percent') as MarkupType };
    // The new client's agreement, then each draft service repriced from it (a product's own pricing kept).
    const t: Terms | null = type === 'customer' || !id ? null : await fetch(`/api/bookings/terms?contactId=${id}`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    setTerms(t);
    setB((cur) => ({ ...cur, contactId: id, contactName: name, contactType: type as Draft['contactType'], lines: status === 'draft' ? cur.lines.map((l) => {
      const rule = l.productId ? t?.rules.find((r) => r.productId === l.productId) : undefined;
      if (l.fixedMarkup && !rule) return l;
      const m = markupFor(t, d0, { type: l.type, productId: l.productId, supplierId: l.supplierId }, pub);
      return { ...l, markup: m.markup, markupType: m.markupType, commissionPct: type !== 'customer' && m.commissionPct ? m.commissionPct : undefined };
    }) : cur.lines }));
  }

  const dateErrors = {
    ret: b.tripType === 'return' && b.departDate && b.returnDate && b.returnDate < b.departDate ? 'The return date can’t be before the departure date.' : '',
    lines: new Set(b.lines.filter((l) => l.date && l.dateTo && l.dateTo < l.date).map((l) => l.id)),
  };
  function setDepart(v: string) {
    // Moving the departure past the return clears the return, so it has to be picked again.
    setB({ ...b, departDate: v, returnDate: b.returnDate && v && b.returnDate < v ? '' : b.returnDate });
  }
  async function save() {
    if (dateErrors.ret) return toast(dateErrors.ret, 'err');
    if (dateErrors.lines.size) return toast('A service ends before it starts. Check the From and To dates marked in red.', 'err');
    setBusy(true);
    try {
      if (booking) { applyResult(await api<Booking>(`/api/bookings/${booking.id}`, 'PATCH', payload(b))); toast('Booking saved.'); router.refresh(); }
      else { const r = await api<Booking>('/api/bookings', 'POST', payload(b)); toast(`Booking ${r.ref} created.`); router.push(`/bookings/${r.id}`); router.refresh(); }
    } catch (e) { toast((e as Error).message, 'err'); } finally { setBusy(false); }
  }
  async function act(action: 'confirm' | 'ticket' | 'cancel' | 'draft', msg: string) {
    if (!booking) return;
    if (dirty) return toast('Save your changes first.', 'err');
    if (action === 'cancel' && !window.confirm('Cancel this booking?')) return;
    try { applyResult(await api<Booking>(`/api/bookings/${booking.id}/status`, 'POST', { action })); toast(msg); router.refresh(); }
    catch (e) { toast((e as Error).message, 'err'); }
  }
  async function createInvoice() {
    if (!booking) return;
    if (dirty) return toast('Save your changes first.', 'err');
    try { const r = await api<{ id: string }>('/api/invoices', 'POST', { bookingId: booking.id }); toast('Draft invoice created.'); router.push(`/invoicing/${r.id}`); router.refresh(); }
    catch (e) { toast((e as Error).message, 'err'); }
  }
  async function createPOs() {
    if (!booking) return;
    if (dirty) return toast('Save your changes first.', 'err');
    try {
      const r = await api<{ made: string[]; booking: Booking }>(`/api/bookings/${booking.id}/purchases`, 'POST');
      applyResult(r.booking); router.refresh();
      toast(r.made.length ? `Created ${r.made.join(', ')}.` : 'Every service with a supplier already has a purchase order.');
    } catch (e) { toast((e as Error).message, 'err'); }
  }
  async function remove() {
    if (!booking || !window.confirm(`Delete ${booking.ref}? Its documents are deleted too. This can’t be undone.`)) return;
    try { await api(`/api/bookings/${booking.id}`, 'DELETE'); toast('Booking deleted.'); router.push('/bookings'); router.refresh(); }
    catch (e) { toast((e as Error).message, 'err'); }
  }

  const hasHotel = b.lines.some((l) => l.type === 'hotel' || l.type === 'package');
  return (
    <>
      <div className="cp">
        <div className="crumbs"><Link className="crumb" href="/bookings">Bookings</Link><span className="sep">/</span><span>{booking?.ref ?? 'New booking'}</span></div>
        <div className="cp-actions">
          {dirty && <span className="dirty">Unsaved changes</span>}
          <button className="btn primary" onClick={save} disabled={busy || (!!booking && !dirty)}>{busy ? 'Saving…' : 'Save'}</button>
          {booking ? (dirty && <button className="btn" onClick={() => setB(saved)}>Discard</button>) : <Link className="btn" href="/bookings">Cancel</Link>}
          {booking && status === 'draft' && <button className="btn" onClick={() => act('confirm', 'Booking confirmed.')}>Confirm booking</button>}
          {booking && status === 'confirmed' && <button className="btn" onClick={() => act('ticket', 'Marked as ticketed.')}>Mark as ticketed</button>}
          {booking && ['draft', 'confirmed', 'ticketed'].includes(status) && <button className="btn" onClick={() => act('cancel', 'Booking cancelled.')}>Cancel booking</button>}
          {booking && status === 'cancelled' && <button className="btn" onClick={() => act('draft', 'Reset to draft.')}>Reset to draft</button>}
          {booking && ['confirmed', 'ticketed'].includes(status) && !booking.invoiceId && <button className="btn" onClick={createInvoice}>Create invoice</button>}
          {booking?.invoiceId && <Link className="btn" href={`/invoicing/${booking.invoiceId}`}>Open invoice {booking.invoiceNumber}</Link>}
          {booking && ['confirmed', 'ticketed', 'invoiced'].includes(status) && saved.lines.some((l) => !l.poId && l.supplierId && l.cost > 0) && <button className="btn" onClick={createPOs}>Create purchase orders</button>}
          {booking && <a className="btn" href={`/print/booking/${booking.id}`} target="_blank" rel="noopener">Print confirmation</a>}
          {booking && hasHotel && <a className="btn" href={`/print/vouchers/${booking.id}`} target="_blank" rel="noopener">Hotel vouchers</a>}
          {booking && status === 'draft' && <button className="btn ghost" onClick={remove}>Delete</button>}
        </div>
        <div className="cp-tools">
          <ol className="statusbar" aria-label="Status">
            {BOOKING_STATES.filter(([k]) => k !== 'cancelled' || status === 'cancelled').map(([k, l]) => (
              <li key={k} className={`${k === status ? 'on' : ''} ${k === 'cancelled' ? 'cancel' : ''}`} aria-current={k === status ? 'step' : undefined}>{l}</li>
            ))}
          </ol>
        </div>
      </div>

      <div className="recpage">
        <div className="recmain">
          <Ticket b={b} booking={booking} />
          {booking?.leadId && <p className="linked">From opportunity <Link className="link" href={`/crm/${booking.leadId}`}>{booking.leadTitle || 'Open'}</Link></p>}
          {!!booking?.purchases?.length && (
            <p className="linked" style={{ flexWrap: 'wrap' }}>Purchase orders {booking.purchases.map((p) => (
              <span key={p.id}><Link className="link" href={`/purchasing/${p.id}`}>{p.ref}</Link> <span className={`badge ${PO_BADGE[p.status]}`}>{label(PO_STATES, p.status)}</span> </span>
            ))}</p>
          )}

          <section className="sheet">
            <h2>Trip details</h2>
            <div className="grid">
              <CustomerPicker value={b.contactId} name={b.contactName || ''} onChange={changeCustomer} disabled={!!booking && status !== 'draft'} />
              <TextField id="f-bdate" label="Booking date" type="date" value={b.bookingDate} onChange={(v) => set('bookingDate', v)} disabled={!headerEditable} />
              <SelectField id="f-trip" label="Trip type" value={b.tripType} options={TRIP_TYPES} onChange={(v) => set('tripType', v as Draft['tripType'])} disabled={!headerEditable} />
              {b.tripType !== 'service' && <TextField id="f-dep" label="Departure" type="date" value={b.departDate} onChange={setDepart} disabled={!headerEditable} />}
              {b.tripType === 'return' && <TextField id="f-ret" label="Return" type="date" value={b.returnDate} min={b.departDate} error={dateErrors.ret} onChange={(v) => set('returnDate', v)} disabled={!headerEditable} />}
              {b.tripType !== 'service' && <TextField id="f-from" label="From (airport code)" value={b.origin} onChange={(v) => set('origin', v.toUpperCase().slice(0, 3))} disabled={!headerEditable} />}
              {b.tripType !== 'service' && <TextField id="f-to" label="To (airport code)" value={b.destination} onChange={(v) => set('destination', v.toUpperCase().slice(0, 3))} disabled={!headerEditable} />}
              <TextField id="f-dname" label="Destination name" value={b.destinationName} onChange={(v) => set('destinationName', v)} disabled={!headerEditable} />
              <TextArea id="f-trav" label="Travellers, one per line, as in passports" rows={3} value={b.travellers} onChange={(v) => set('travellers', v)} disabled={!headerEditable} />
            </div>
          </section>

          <section className="sheet">
            <h2>Services</h2>
            {b.lines.length ? (
              <div className="table-wrap">
                <table className="lines">
                  <thead><tr><th>Type</th><th>Description</th><th>From</th><th>To</th><th>Supplier</th>{costs && <><th className="num">Cost</th><th className="num">Markup</th></>}<th className="num">Price</th>{linesEditable && <th><span className="sr">Remove</span></th>}</tr></thead>
                  <tbody>
                    {b.lines.map((l) => linesEditable ? (
                      <tr key={l.id}>
                        <td><select aria-label="Service type" value={l.type} onChange={(e) => { const nt = e.target.value as BookingLine['type']; const was = mFor(l.type, l.productId, null, l.supplierId); const follow = !l.fixedMarkup && was.markup === l.markup && was.markupType === (l.markupType ?? 'percent'); setLine(l.id, { type: nt, ...(follow ? mFor(nt, l.productId, null, l.supplierId) : {}) }); }}>{SERVICE_TYPES.map(([k, lb]) => <option key={k} value={k}>{lb}</option>)}</select></td>
                        <td><input className="w-desc" aria-label="Description" value={l.desc} onChange={(e) => setLine(l.id, { desc: e.target.value })} />
                          {(l.contract || l.cancelBy || l.payBy || (b2b && (l.commissionPct || terms?.rules.some((r) => r.model === 'commission')))) && <div className="lnmeta">
                            {l.contract && <span title={l.contract.breakdown}><Link className="link" href={`/contracts/${l.contract.id}`}>{l.contract.ref}</Link>{costs && <> · contract net {money(l.contract.amount, l.contract.currency)}{l.contract.currency !== 'USD' ? ` = ${money(l.contract.cost)}` : ''}</>}
                              {costs && Math.abs(l.contract.cost - l.cost) > 0.004 && <span className="badge b-amber" style={{ marginLeft: 4 }}>cost changed: {money(l.cost)}</span>}</span>}
                            {b2b && <label>Agency commission <input className="w-pct" type="number" min={0} max={100} step="0.5" aria-label="Agency commission %" value={l.commissionPct ?? ''} placeholder="0" onChange={(e) => setLine(l.id, { commissionPct: e.target.value === '' ? undefined : Number(e.target.value) })} />%{l.commissionPct ? ` = ${money(commissionOf(sell(l), l.commissionPct))}` : ''}</label>}
                            <label>Free cancellation until <DateInput aria-label="Free cancellation until" value={l.cancelBy ?? ''} onChange={(v) => setLine(l.id, { cancelBy: v })} /></label>
                            {costs && <label>Pay supplier by <DateInput aria-label="Pay supplier by" value={l.payBy ?? ''} onChange={(v) => setLine(l.id, { payBy: v })} /></label>}
                          </div>}
                        </td>
                        <td><DateInput aria-label="Service date" value={l.date} onChange={(v) => setLine(l.id, { date: v, dateTo: l.dateTo && v && l.dateTo < v ? '' : l.dateTo })} /></td>
                        <td><DateInput aria-label="Service end date" value={l.dateTo} min={l.date || undefined} aria-invalid={dateErrors.lines.has(l.id) || undefined} className={dateErrors.lines.has(l.id) ? 'bad' : ''} onChange={(v) => setLine(l.id, { dateTo: v })} /></td>
                        <td><select aria-label="Supplier" value={l.supplierId} onChange={(e) => { const ns = e.target.value; const was = mFor(l.type, l.productId, null, l.supplierId); const follow = !l.fixedMarkup && was.markup === l.markup && was.markupType === (l.markupType ?? 'percent') && (was.commissionPct ?? 0) === (l.commissionPct ?? 0); setLine(l.id, { supplierId: ns, ...(follow ? mFor(l.type, l.productId, null, ns) : {}) }); }}>{supplierOpts.map(([k, lb]) => <option key={k} value={k}>{lb}</option>)}</select></td>
                        {costs && <><td className="num"><input className="w-num" type="number" min={0} step="0.01" aria-label="Cost" value={l.cost} disabled={l.api?.status === 'held' || l.api?.status === 'confirmed'} title={l.api?.status === 'held' || l.api?.status === 'confirmed' ? `Set by ${l.api.provider}` : undefined} onChange={(e) => setLine(l.id, { cost: parseFloat(e.target.value) || 0 })} /></td>
                        <td className="num"><span className="mk">
                          <input className="w-pct" type="number" min={0} step={l.markupType === 'amount' ? '0.01' : '0.5'} aria-label={l.markupType === 'amount' ? 'Markup amount in USD' : 'Markup percent'} value={l.markup} onChange={(e) => setLine(l.id, { markup: parseFloat(e.target.value) || 0 })} />
                          <select aria-label="Markup type" value={l.markupType ?? 'percent'} onChange={(e) => setLine(l.id, { markupType: e.target.value as MarkupType })}>{MARKUP_TYPES.map(([k, lb]) => <option key={k} value={k}>{lb}</option>)}</select>
                        </span></td></>}
                        <td className="num">{costs || l.cost || l.markup ? money(sell(l)) : <span className="muted" title="Priced by someone with access to costs">To be priced</span>}</td>
                        <td><button className="icon-btn" aria-label="Remove service" onClick={() => set('lines', b.lines.filter((x) => x.id !== l.id))}>×</button></td>
                      </tr>
                    ) : (
                      <tr key={l.id}>
                        <td>{label(SERVICE_TYPES, l.type)}</td><td>{l.desc}{(l.contract || l.cancelBy || l.payBy) && <div className="lnmeta">{l.contract && <Link className="link" href={`/contracts/${l.contract.id}`}>{l.contract.ref}</Link>}{l.cancelBy && <span>Free cancellation until {fmtDate(l.cancelBy)}</span>}{costs && l.payBy && <span>Pay supplier by {fmtDate(l.payBy)}</span>}</div>}</td><td>{l.date ? fmtDate(l.date) : ''}</td><td>{l.dateTo ? fmtDate(l.dateTo) : ''}</td>
                        <td>{suppliers.find((s) => s.id === l.supplierId)?.name ?? ''}</td>{costs && <><td className="num">{money(l.cost)}</td><td className="num">{fmtMarkup(l.markup, l.markupType)}</td></>}<td className="num">{money(sell(l))}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : <div className="empty">No services yet. Add a flight, hotel or other service to price this trip.</div>}
            {fromContract && <ContractPicker from={b.departDate} to={b.returnDate} onPick={addPicked} onClose={() => setFromContract(false)} />}
            {picker && <CataloguePicker channel={channel} pricing={pricing} onPick={addProduct} onClose={() => setPicker(false)} />}
            {linesEditable && <div className="addrow"><button className="btn" onClick={addLine}>Add service</button><button className="btn" onClick={() => setPicker(true)}>Add from catalogue</button>{costs && <button className="btn" onClick={() => setFromContract(true)}>Add from contract</button>}
              <span className="muted" style={{ alignSelf: 'center', fontSize: 13.5 }}>{costs ? <>{terms?.tierName || terms?.rules.length ? <>New services get this client’s agreement{terms.tierName ? ` (${terms.tierName} tier)` : ''}, then the {channel} default of {fmtMarkup(rate, rateType)}.</> : <>New services get the {channel} markup of {fmtMarkup(rate, rateType)}.</>} Every markup stays editable.</> : 'New services are priced by someone with access to costs.'}</span></div>}
            <div className="totals">
              {costs && <><div><span>Supplier cost</span><b>{money(t.cost)}</b></div>
              <div><span>Margin</span><b>{money(t.margin)}</b></div></>}
              <div className="grand"><span>Total price</span><b>{money(t.total)}</b></div>
              {b2b && b.lines.some((l) => l.commissionPct) && <div><span>Agency commission (paid back once the invoice is paid)</span><b>{money(b.lines.reduce((s, l) => s + commissionOf(sell(l), l.commissionPct), 0))}</b></div>}
            </div>
          </section>

          <section className="sheet">
            <h2>Notes</h2>
            <div className="grid">
              <TextArea id="f-tnotes" label="Notes for the customer, printed on the confirmation" rows={5} value={b.tripNotes} onChange={(v) => set('tripNotes', v)} />
              <TextArea id="f-notes" label="Internal notes, staff only" rows={Math.min(24, Math.max(5, b.notes.split('\n').length + 1))} value={b.notes} onChange={(v) => set('notes', v)} disabled={!costs} />
            </div>
          </section>

          {booking && <TravellerDetails bookingId={booking.id} travellers={booking.travellers} dirty={dirty} initial={pax ?? []} />}
          {booking && <ProviderPanel booking={booking} dirty={dirty} onChange={applyResult} />}
          {booking ? <DocumentsPanel model="booking" id={booking.id} docs={booking.docs} travellers={travList(b.travellers)} defaultKind="ticket" showPortal
            emptyText="No documents yet. Attach tickets, vouchers, e-visas or passports here." onChange={() => setTick((x) => x + 1)} /> :
            <section className="sheet"><h2>Documents</h2><p className="muted" style={{ margin: 0 }}>Save the booking first, then attach tickets, vouchers and passports.</p></section>}
        </div>
        {booking ? <ActivityPanel model="booking" id={booking.id} refreshKey={tick} /> :
          <aside className="chatter"><h3>Activity</h3><p className="muted" style={{ margin: 0 }}>Nothing is saved until you select Save.</p></aside>}
      </div>
    </>
  );
}
