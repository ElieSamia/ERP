'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { MARKUP_TYPES, SERVICE_TYPES, fmtDate, fmtMarkup, label, money, type MarkupType } from '@/lib/constants';
import { RATE_PER, RULE_HOW, type Agreement, type AgreementRule, type PriceResult, type Tier, type TierMarkup } from '@/lib/contracts';
import type { Option } from '@/lib/types';
import { DateInput } from './DateInput';
import { useToast } from './Toast';

async function call<T>(url: string, method: string, body?: unknown, form?: FormData): Promise<T> {
  const r = await fetch(url, { method, headers: form ? undefined : { 'Content-Type': 'application/json' }, body: form ?? (body !== undefined ? JSON.stringify(body) : undefined) });
  const d = await r.json().catch(() => ({}));
  if (r.status === 401) { window.location.reload(); throw new Error('Sign in again.'); }
  if (!r.ok) throw new Error((d as { error?: string }).error || 'Something went wrong. Try again.');
  return d as T;
}
const uid = () => Math.random().toString(36).slice(2, 12);
const TYPES: [string, string][] = [['all', 'Any other service'], ...SERVICE_TYPES.map(([k, l]) => [k, l] as [string, string])];

function MarkupInput({ value, onChange, disabled, name }: { value: TierMarkup | undefined; onChange: (v: TierMarkup | undefined) => void; disabled?: boolean; name: string }) {
  return <span className="mk">
    <input className="w-pct" type="number" min={0} step="0.5" aria-label={`${name} markup`} placeholder="—" value={value?.markup ?? ''} disabled={disabled}
      onChange={(e) => onChange(e.target.value === '' ? undefined : { markup: Number(e.target.value), markupType: value?.markupType ?? 'percent' })} />
    <select aria-label={`${name} markup type`} value={value?.markupType ?? 'percent'} disabled={disabled || !value} onChange={(e) => value && onChange({ ...value, markupType: e.target.value as MarkupType })}>{MARKUP_TYPES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
  </span>;
}

/** Price tiers: named sets of markups per service type that agencies are put in (Gold, Silver…). */
export function TiersEditor({ initial, readOnly }: { initial: Tier[]; readOnly: boolean }) {
  const toast = useToast();
  const [tiers, setTiers] = useState<Tier[]>(initial);
  const [saved, setSaved] = useState(JSON.stringify(initial));
  const [busy, setBusy] = useState(false);
  const dirty = JSON.stringify(tiers) !== saved;
  const up = (i: number, p: Partial<Tier>) => setTiers(tiers.map((t, j) => (j === i ? { ...t, ...p } : t)));
  async function save() {
    setBusy(true);
    try { const r = await call<Tier[]>('/api/contracts/tiers', 'PATCH', tiers); setTiers(r); setSaved(JSON.stringify(r)); toast('Tiers saved. New quotes use them; confirmed bookings keep their prices.'); }
    catch (e) { toast((e as Error).message, 'err'); } finally { setBusy(false); }
  }
  return (
    <>
      <div className="cp">
        <div className="crumbs"><Link className="crumb" href="/contracts">Contracts</Link><span className="sep">/</span><span>Price tiers</span></div>
        <div className="cp-actions">{dirty && <span className="dirty">Unsaved changes</span>}{!readOnly && <button className="btn primary" disabled={busy || !dirty} onClick={save}>{busy ? 'Saving…' : 'Save'}</button>}</div>
      </div>
      <p className="hint">Tiers are optional: leave them empty and use each agency’s own rules instead. A tier is the markup an agency gets per service type on your net cost: % or a fixed USD amount. Put an agency in a tier on its contact page (Agreement). An agency’s own rules come first; the channel default from Settings applies when a type is left empty. Every price stays editable on the booking.</p>
      {tiers.length ? <div className="table-wrap"><table className="lines">
        <thead><tr><th>Tier</th>{TYPES.map(([, l]) => <th key={l}>{l}</th>)}{!readOnly && <th />}</tr></thead>
        <tbody>{tiers.map((t, i) => <tr key={t.id || i}>
          <td><input aria-label="Tier name" value={t.name} disabled={readOnly} onChange={(e) => up(i, { name: e.target.value })} /></td>
          {TYPES.map(([k, l]) => <td key={k}><MarkupInput name={`${t.name} ${l}`} disabled={readOnly} value={t.markups[k as keyof Tier['markups']]} onChange={(v) => { const m = { ...t.markups }; if (v) m[k as keyof Tier['markups']] = v; else delete m[k as keyof Tier['markups']]; up(i, { markups: m }); }} /></td>)}
          {!readOnly && <td><button className="icon-btn" aria-label={`Remove ${t.name}`} onClick={() => setTiers(tiers.filter((_, j) => j !== i))}>×</button></td>}
        </tr>)}</tbody></table></div> : <div className="empty">No tiers yet.</div>}
      {!readOnly && <div className="addrow"><button className="btn" onClick={() => setTiers([...tiers, { id: '', name: tiers.length ? '' : 'Gold', markups: {} }])}>Add tier</button></div>}
    </>
  );
}

/** An agency's or company's agreement, on its contact page: tier, own rules, payment terms, the signed PDF. */
export function AgreementPanel({ contactId, initial, tiers, products, suppliers, readOnly }: { contactId: string; initial: Agreement; tiers: Tier[]; products: Option[]; suppliers: Option[]; readOnly: boolean }) {
  const toast = useToast();
  const router = useRouter();
  const [a, setA] = useState<Agreement>(initial);
  const [saved, setSaved] = useState(JSON.stringify(initial));
  const [busy, setBusy] = useState(false);
  const dirty = JSON.stringify(a) !== saved;
  const tier = tiers.find((t) => t.id === a.tierId);
  const apply = (r: { agreement: Agreement }) => { setA(r.agreement); setSaved(JSON.stringify(r.agreement)); };
  async function save() {
    setBusy(true);
    try { apply(await call(`/api/contracts/agreements/${contactId}`, 'PATCH', a)); toast('Agreement saved. New quotes for this account use it.'); router.refresh(); }
    catch (e) { toast((e as Error).message, 'err'); } finally { setBusy(false); }
  }
  const upRule = (rid: string, p: Partial<AgreementRule>) => setA({ ...a, rules: a.rules.map((r) => (r.id === rid ? { ...r, ...p } : r)) });
  return (
    <section className="sheet">
      <h2>Agreement {a.version > 0 && <span className="muted" style={{ fontWeight: 400, fontSize: 13 }}>version {a.version}{a.updatedBy ? `, saved by ${a.updatedBy}` : ''}</span>}</h2>
      <div className="grid">
        <label className="fld"><span>Price tier</span><select value={a.tierId} disabled={readOnly} onChange={(e) => setA({ ...a, tierId: e.target.value })}><option value="">None (channel default)</option>{tiers.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></label>
        <label className="fld"><span>Payment days after invoice</span><input type="number" min={0} value={a.paymentDays ?? ''} placeholder="Default" disabled={readOnly} onChange={(e) => setA({ ...a, paymentDays: e.target.value === '' ? null : Number(e.target.value) })} /></label>
        <label className="fld"><span>Deposit at confirmation (%)</span><input type="number" min={0} max={100} value={a.depositPct ?? ''} placeholder="None" disabled={readOnly} onChange={(e) => setA({ ...a, depositPct: e.target.value === '' ? null : Number(e.target.value) })} /></label>
        <label className="fld"><span>Valid from (optional)</span><DateInput value={a.validFrom} disabled={readOnly} onChange={(v) => setA({ ...a, validFrom: v })} /></label>
        <label className="fld"><span>Valid until (optional)</span><DateInput value={a.validTo} min={a.validFrom || undefined} disabled={readOnly} onChange={(v) => setA({ ...a, validTo: v })} /></label>
      </div>
      {tier && <p className="hint">{tier.name}: {Object.entries(tier.markups).map(([k, m]) => `${k === 'all' ? 'other services' : label(SERVICE_TYPES, k)} ${fmtMarkup(m!.markup, m!.markupType)}`).join(' · ') || 'no markups set'}.</p>}
      <h3 style={{ fontSize: 14, margin: '10px 0 4px' }}>This account’s own rules</h3>
      <p className="hint" style={{ marginTop: 0 }}>A rule for a product comes first, then a supplier, then a service type, then the tier, then the channel default. Each rule is a markup on net, a fixed fee, or a commission on your public price. Prices can still be changed on each booking.</p>
      {a.rules.length > 0 && <div className="table-wrap"><table className="lines"><thead><tr><th>Applies to</th><th>Service (for a supplier)</th><th>How</th><th>Value</th><th>Note</th>{!readOnly && <th />}</tr></thead>
        <tbody>{a.rules.map((r) => {
          const how = r.model === 'commission' ? 'commission' : r.markupType;
          return <tr key={r.id}>
          <td><select aria-label="Rule applies to" value={r.productId ? `p:${r.productId}` : r.supplierId ? `s:${r.supplierId}` : `t:${r.type}`} disabled={readOnly} onChange={(e) => { const v = e.target.value, k = v.slice(2);
            upRule(r.id, v.startsWith('p:') ? { productId: k, productName: products.find((p) => p.id === k)?.name ?? '', supplierId: '', supplierName: '', type: '' }
              : v.startsWith('s:') ? { productId: '', productName: '', supplierId: k, supplierName: suppliers.find((s) => s.id === k)?.name ?? '', type: '' }
              : { productId: '', productName: '', supplierId: '', supplierName: '', type: k as AgreementRule['type'] }); }}>
            <optgroup label="Service type">{SERVICE_TYPES.map(([k, l]) => <option key={k} value={`t:${k}`}>{l}</option>)}</optgroup>
            {suppliers.length > 0 && <optgroup label="Supplier">{suppliers.map((s) => <option key={s.id} value={`s:${s.id}`}>{s.name}</option>)}</optgroup>}
            {products.length > 0 && <optgroup label="Product">{products.map((p) => <option key={p.id} value={`p:${p.id}`}>{p.name}</option>)}</optgroup>}
          </select></td>
          <td>{r.supplierId ? <select aria-label="Service for this supplier" value={r.type} disabled={readOnly} onChange={(e) => upRule(r.id, { type: e.target.value as AgreementRule['type'] })}><option value="">Any</option>{SERVICE_TYPES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select> : <span className="muted">—</span>}</td>
          <td><select aria-label="How it is priced" value={how} disabled={readOnly} onChange={(e) => upRule(r.id, e.target.value === 'commission' ? { model: 'commission', markupType: 'percent' } : { model: 'markup', markupType: e.target.value as MarkupType })}>{RULE_HOW.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></td>
          <td><input className="w-pct" type="number" min={0} step="0.5" aria-label="Rule value" value={r.markup} disabled={readOnly} onChange={(e) => upRule(r.id, { markup: Number(e.target.value) })} /> {how === 'amount' ? 'USD' : '%'}</td>
          <td><input aria-label="Rule note" value={r.note} disabled={readOnly} onChange={(e) => upRule(r.id, { note: e.target.value })} /></td>
          {!readOnly && <td><button className="icon-btn" aria-label="Remove rule" onClick={() => setA({ ...a, rules: a.rules.filter((x) => x.id !== r.id) })}>×</button></td>}
        </tr>; })}</tbody></table></div>}
      {!readOnly && <div className="addrow"><button className="btn ghost" onClick={() => setA({ ...a, rules: [...a.rules, { id: uid(), productId: '', productName: '', supplierId: '', supplierName: '', type: 'hotel', model: 'markup', markup: 0, markupType: 'percent', note: '' }] })}>Add rule</button></div>}
      {a.rules.some((r) => r.model === 'commission') && <p className="hint">Commission: the agency is invoiced at your public (B2C) price and earns this % of it, once its invoice is paid. Commissions are paid back monthly from Contracts → Commissions.</p>}
      <label className="fld wide"><span>Notes (internal)</span><textarea rows={2} value={a.notes} disabled={readOnly} onChange={(e) => setA({ ...a, notes: e.target.value })} /></label>
      <div className="addrow">
        {!readOnly && <button className="btn primary" disabled={busy || !dirty} onClick={save}>{busy ? 'Saving…' : 'Save agreement'}</button>}
        {dirty && <span className="dirty">Unsaved changes</span>}
      </div>
      <h3 style={{ fontSize: 14, margin: '12px 0 4px' }}>Signed agreement</h3>
      {a.docs.length ? <ul className="plain">{a.docs.map((d) => <li key={d.id}><a className="link" href={`/api/contracts/agreements/${contactId}/docs/${d.id}`} target="_blank" rel="noreferrer">{d.name}</a>
        {!readOnly && <button className="btn ghost" style={{ marginLeft: 8 }} onClick={async () => { if (!window.confirm(`Remove ${d.name}?`)) return; try { apply(await call(`/api/contracts/agreements/${contactId}/docs/${d.id}`, 'DELETE')); } catch (e) { toast((e as Error).message, 'err'); } }}>Remove</button>}</li>)}</ul> : <p className="muted" style={{ marginTop: 0 }}>No document yet.</p>}
      {!readOnly && <label className="btn">Upload<input type="file" hidden onChange={async (e) => { const x = e.target.files?.[0]; e.target.value = ''; if (!x) return; const form = new FormData(); form.append('file', x, x.name); try { const r = await call<{ agreement: Agreement }>(`/api/contracts/agreements/${contactId}/docs`, 'POST', undefined, form); setA({ ...a, docs: r.agreement.docs }); setSaved(JSON.stringify({ ...JSON.parse(saved), docs: r.agreement.docs })); toast('Document added.'); } catch (err) { toast((err as Error).message, 'err'); } }} /></label>}
    </section>
  );
}

type CheckRow = PriceResult & { contractId: string; ref: string; contract: string; provider: string; destination: string; lineId: string; line: string; meal: string; per: string; markup: TierMarkup & { from: string; commissionPct: number }; price: number; commission: number };
/** The rate checker: every active contract line for these dates and travellers, with the net and one client's price. */
export function RateCheck({ suppliers, clients }: { suppliers: Option[]; clients: (Option & { type: string })[] }) {
  const toast = useToast();
  const [q, setQ] = useState({ type: 'hotel', providerId: '', text: '', from: '', to: '', adults: 2, ages: '', units: 1, contactId: '' });
  const [rows, setRows] = useState<CheckRow[] | null>(null);
  const [busy, setBusy] = useState(false);
  async function run() {
    setBusy(true);
    try {
      const cl = clients.find((c) => c.id === q.contactId);
      setRows(await call<CheckRow[]>('/api/contracts/check', 'POST', { type: q.type, providerId: q.providerId, text: q.text, from: q.from, to: q.to, adults: q.adults, units: q.units, childAges: q.ages.split(/[,\s]+/).filter(Boolean).map(Number), contactId: q.contactId, contactType: cl?.type ?? 'customer' }));
    } catch (e) { toast((e as Error).message, 'err'); } finally { setBusy(false); }
  }
  const ok = rows?.filter((r) => r.ok) ?? [], bad = rows?.filter((r) => !r.ok) ?? [];
  return (
    <>
      <div className="cp">
        <div className="crumbs"><Link className="crumb" href="/contracts">Contracts</Link><span className="sep">/</span><span>Rate check</span></div>
      </div>
      <section className="sheet">
        <div className="grid">
          <label className="fld"><span>Service</span><select value={q.type} onChange={(e) => setQ({ ...q, type: e.target.value })}><option value="">Any</option>{SERVICE_TYPES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
          <label className="fld"><span>Destination, hotel or contract</span><input value={q.text} placeholder="Istanbul" onChange={(e) => setQ({ ...q, text: e.target.value })} /></label>
          <label className="fld"><span>Provider</span><select value={q.providerId} onChange={(e) => setQ({ ...q, providerId: e.target.value })}><option value="">Any</option>{suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
          <label className="fld"><span>From</span><DateInput value={q.from} onChange={(v) => setQ({ ...q, from: v })} /></label>
          <label className="fld"><span>To (nights end)</span><DateInput value={q.to} min={q.from || undefined} onChange={(v) => setQ({ ...q, to: v })} /></label>
          <label className="fld"><span>Adults</span><input type="number" min={0} value={q.adults} onChange={(e) => setQ({ ...q, adults: Number(e.target.value) })} /></label>
          <label className="fld"><span>Children’s ages</span><input value={q.ages} placeholder="8, 4" onChange={(e) => setQ({ ...q, ages: e.target.value })} /></label>
          <label className="fld"><span>Rooms or units</span><input type="number" min={1} value={q.units} onChange={(e) => setQ({ ...q, units: Number(e.target.value) })} /></label>
          <label className="fld"><span>Price for (optional)</span><select value={q.contactId} onChange={(e) => setQ({ ...q, contactId: e.target.value })}><option value="">B2C customer (channel default)</option>{clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
        </div>
        <div className="addrow"><button className="btn primary" disabled={busy || !q.from} onClick={run}>{busy ? 'Checking…' : 'Check rates'}</button></div>
      </section>
      {rows && (ok.length ? <div className="table-wrap"><table>
        <thead><tr><th>Option</th><th>Provider</th><th>Contract</th><th className="num">Net</th><th className="num">Net USD</th><th>Markup</th><th className="num">Client price</th><th>Cancellation</th></tr></thead>
        <tbody>{ok.map((r) => <tr key={r.contractId + r.lineId}>
          <td><strong>{r.line}</strong>{r.meal && <span className="muted"> · {r.meal}</span>} <span className="muted" style={{ fontSize: 12.5 }}>({label(RATE_PER, r.per)})</span>{r.warnings.map((w) => <div key={w} className="muted" style={{ fontSize: 12.5 }}>⚠ {w}</div>)}</td>
          <td>{r.provider}</td><td><Link className="link" href={`/contracts/${r.contractId}`}>{r.ref}</Link> <span className="muted">{r.destination}</span></td>
          <td className="num">{money(r.total, r.currency)}</td><td className="num">{money(r.costUSD)}</td>
          <td><span title={`From: ${r.markup.from}`}>{r.markup.commissionPct ? `${r.markup.commissionPct}% commission` : fmtMarkup(r.markup.markup, r.markup.markupType)}</span> <span className="muted" style={{ fontSize: 12 }}>{r.markup.from}</span></td>
          <td className="num"><b>{money(r.price)}</b>{r.commission > 0 && <div className="muted" style={{ fontSize: 12.5 }}>agency commission {money(r.commission)}</div>}</td>
          <td>{r.cancelBy ? `Free until ${fmtDate(r.cancelBy)}` : 'Non-refundable'}</td>
        </tr>)}</tbody></table></div> : <div className="empty">No contract line can be priced for these dates and travellers.</div>)}
      {bad.length > 0 && <details style={{ marginTop: 10 }}><summary className="muted">{bad.length} option{bad.length === 1 ? '' : 's'} that can’t be priced</summary>
        <ul>{bad.map((r) => <li key={r.contractId + r.lineId}>{r.ref} {r.line}: {r.errors.join(' ')}</li>)}</ul></details>}
      <p className="hint">Nets come from active contracts; client prices use the client’s agreement (tier or rules) or the channel default. On a booking, “Add from contract” adds an option as a service you can still edit.</p>
    </>
  );
}

type CRow = { contactId: string; contactName: string; bookingId: string; bookingRef: string; lineId: string; desc: string; base: number; pct: number; amount: number; status: 'pending' | 'earned' | 'paid'; earnedAt: string; invoiceNumber: string; payoutRef: string };
type PayoutRow = { id: string; ref: string; contactName: string; date: string; upTo: string; total: number; expenseId: string; expenseRef: string; by: string; items: unknown[] };
/**
 * Sub-agent commissions: per agency, what is waiting for its invoice to be paid, what is earned and unpaid, and the
 * payouts made. Paying records the payout and posts one expense from the chosen account.
 */
export function CommissionsBoard({ rows, payouts, accounts, readOnly }: { rows: CRow[]; payouts: PayoutRow[]; accounts: Option[]; readOnly: boolean }) {
  const toast = useToast();
  const router = useRouter();
  const today = new Date().toISOString().slice(0, 10);
  const lastMonthEnd = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 0)).toISOString().slice(0, 10);
  const [pay, setPay] = useState<{ contactId: string; name: string; upTo: string; date: string; accountId: string; reference: string } | null>(null);
  const [open, setOpen] = useState('');
  const agencies = [...new Map(rows.map((r) => [r.contactId, r.contactName])).entries()].sort((x, y) => x[1].localeCompare(y[1]));
  const sum = (xs: CRow[]) => xs.reduce((s, r) => s + r.amount, 0);
  async function doPay() {
    if (!pay) return;
    try { const r = await call<{ ref: string; total: number }>('/api/contracts/commissions/pay', 'POST', pay); toast(`${r.ref}: ${money(r.total)} paid, and posted as an expense.`); setPay(null); router.refresh(); }
    catch (e) { toast((e as Error).message, 'err'); }
  }
  async function undo(p: PayoutRow) {
    if (!window.confirm(`Cancel payout ${p.ref}? Its commissions go back to earned and expense ${p.expenseRef} is deleted.`)) return;
    try { await call(`/api/contracts/commissions/payouts/${p.id}`, 'DELETE'); toast('Payout cancelled.'); router.refresh(); } catch (e) { toast((e as Error).message, 'err'); }
  }
  return (
    <>
      <div className="cp"><div className="crumbs"><Link className="crumb" href="/contracts">Contracts</Link><span className="sep">/</span><span>Commissions</span></div></div>
      <p className="hint">A commission is earned when the agency’s invoice for the booking is fully paid, and paid back monthly. Commissions come from commission rules in agency agreements, or are typed on a booking line.</p>
      {!agencies.length ? <div className="empty">No commissions yet.</div> : <div className="table-wrap"><table>
        <thead><tr><th>Agency</th><th className="num">Waiting for payment of the invoice</th><th className="num">Earned, to pay</th><th className="num">Paid</th>{!readOnly && <th />}</tr></thead>
        <tbody>{agencies.map(([id, name]) => {
          const mine = rows.filter((r) => r.contactId === id), earned = mine.filter((r) => r.status === 'earned');
          return [<tr key={id}>
            <td><button className="link" style={{ background: 'none', border: 0, padding: 0, cursor: 'pointer' }} onClick={() => setOpen(open === id ? '' : id)}>{open === id ? '▾' : '▸'} {name}</button></td>
            <td className="num">{money(sum(mine.filter((r) => r.status === 'pending')))}</td><td className="num"><b>{money(sum(earned))}</b></td><td className="num">{money(sum(mine.filter((r) => r.status === 'paid')))}</td>
            {!readOnly && <td>{earned.length > 0 && <button className="btn" onClick={() => setPay({ contactId: id, name, upTo: earned.some((r) => r.earnedAt <= lastMonthEnd) ? lastMonthEnd : today, date: today, accountId: accounts[0]?.id ?? '', reference: '' })}>Pay</button>}</td>}
          </tr>, open === id && <tr key={`${id}-d`}><td colSpan={readOnly ? 4 : 5}><table className="lines"><thead><tr><th>Booking</th><th>Service</th><th className="num">Price</th><th className="num">%</th><th className="num">Commission</th><th>Status</th></tr></thead>
            <tbody>{mine.map((r) => <tr key={r.bookingId + r.lineId}><td><Link className="link" href={`/bookings/${r.bookingId}`}>{r.bookingRef}</Link></td><td>{r.desc}</td><td className="num">{money(r.base)}</td><td className="num">{r.pct}</td><td className="num">{money(r.amount)}</td>
              <td>{r.status === 'paid' ? `Paid (${r.payoutRef})` : r.status === 'earned' ? `Earned ${fmtDate(r.earnedAt)}` : `Waiting${r.invoiceNumber ? ` (${r.invoiceNumber})` : ': not invoiced'}`}</td></tr>)}</tbody></table></td></tr>];
        })}</tbody></table></div>}
      {pay && <div className="sheet" style={{ marginTop: 12 }}>
        <h2>Pay {pay.name}</h2>
        <div className="grid">
          <label className="fld"><span>Commissions earned up to</span><DateInput value={pay.upTo} onChange={(v) => setPay({ ...pay, upTo: v })} /></label>
          <label className="fld"><span>Paid on</span><DateInput value={pay.date} onChange={(v) => setPay({ ...pay, date: v })} /></label>
          <label className="fld"><span>Paid from</span><select value={pay.accountId} onChange={(e) => setPay({ ...pay, accountId: e.target.value })}>{accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
          <label className="fld"><span>Reference (optional)</span><input value={pay.reference} onChange={(e) => setPay({ ...pay, reference: e.target.value })} /></label>
        </div>
        <p className="muted">Total: <b>{money(sum(rows.filter((r) => r.contactId === pay.contactId && r.status === 'earned' && r.earnedAt <= pay.upTo)))}</b></p>
        <div className="addrow"><button className="btn" onClick={() => setPay(null)}>Cancel</button><button className="btn primary" onClick={doPay}>Record the payment</button></div>
      </div>}
      <h2 style={{ marginTop: 20 }}>Payouts</h2>
      {payouts.length ? <div className="table-wrap"><table><thead><tr><th>Payout</th><th>Agency</th><th>Paid on</th><th>Earned up to</th><th className="num">Total</th><th>Expense</th>{!readOnly && <th />}</tr></thead>
        <tbody>{payouts.map((p) => <tr key={p.id}><td>{p.ref}</td><td>{p.contactName}</td><td>{fmtDate(p.date)}</td><td>{fmtDate(p.upTo)}</td><td className="num">{money(p.total)}</td>
          <td><Link className="link" href={`/expenses/${p.expenseId}`}>{p.expenseRef}</Link></td>{!readOnly && <td><button className="btn ghost" onClick={() => undo(p)}>Cancel</button></td>}</tr>)}</tbody></table></div> : <p className="muted">No payouts yet.</p>}
    </>
  );
}
