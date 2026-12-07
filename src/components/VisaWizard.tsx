'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { money } from '@/lib/constants';
import { PURPOSES, VISA_BADGE } from '@/lib/visa';
import { CustomerPicker } from './CustomerPicker';
import { CountryPicker, CountrySelect } from './CountryPicker';
import { SelectField, TextField } from './Fields';
import { useToast } from './Toast';

type Offer = { id: string; name: string; type: string; price: number; procMin: number; procMax: number; unavailable: string };
type Dest = { id: string; name: string; region: string; notes: string; result: string; offers: Offer[]; unavailable: Offer[] };
type Found = { blocked: boolean; questions: string[]; dests: Dest[] };

async function post<T>(url: string, body: unknown): Promise<T> {
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const d = await r.json().catch(() => ({}));
  if (r.status === 401) { window.location.reload(); throw new Error('Sign in again.'); }
  if (!r.ok) throw new Error((d as { error?: string }).error || 'Something went wrong. Try again.');
  return d as T;
}

/**
 * Starting a visa request: passport and residence first, then only the destinations and visas we handle for them.
 * Used in the portal (the agency's own account) and in the ERP (our team, for an agency they choose).
 */
export function VisaWizard({ base, open, staff, defaultResidence }: { base: string; open: string; staff?: { contact: { id: string; name: string; type: string } | null; leadId: string; leadRef: string }; defaultResidence: string }) {
  const router = useRouter();
  const toast = useToast();
  const [client, setClient] = useState(staff?.contact ?? null);
  const [f, setF] = useState({ contactId: staff?.contact?.id ?? '', passport: '', residence: defaultResidence || 'LB', purpose: 'tourism', travelDate: '', age: '' });
  const [holds, setHolds] = useState<string[] | null>(null);
  const [found, setFound] = useState<Found | null>(null);
  const [pick, setPick] = useState<{ dest: Dest; offer: Offer } | null>(null);
  const [go, setGo] = useState({ express: false, returnDate: '' });
  const [busy, setBusy] = useState(false);
  const ctx = () => ({ contactId: f.contactId || undefined, passport: f.passport, residence: f.residence, purpose: f.purpose, travelDate: f.travelDate, holds, age: f.age === '' ? null : Number(f.age) });
  async function find() {
    setBusy(true); setPick(null);
    try { setFound(await post<Found>(`${base}/eligible`, ctx())); } catch (e) { toast((e as Error).message, 'err'); } finally { setBusy(false); }
  }
  async function start() {
    if (!pick) return;
    setBusy(true);
    try { const r = await post<{ id: string }>(`${base}/requests`, { ...ctx(), leadId: staff?.leadId || '', productId: pick.offer.id, express: go.express, returnDate: go.returnDate }); router.push(`${open}/${r.id}`); }
    catch (e) { toast((e as Error).message, 'err'); setBusy(false); }
  }
  const reset = () => { setFound(null); setPick(null); };
  const askHolds = found?.questions.includes('holdsVisa');
  const askAge = found?.questions.some((q) => q === 'ageUnder' || q === 'ageFrom');
  return (
    <>
      <section className="sheet">
        <h2>1. The travellers</h2>
        <div className="grid">
          {staff && <div className="fld wide"><span>Client: agency, corporate or individual customer{staff.leadRef ? ` (from opportunity ${staff.leadRef})` : ''}</span>
            <CustomerPicker value={f.contactId} name={client?.name ?? ''} disabled={!!staff.leadId} onChange={(id, name, type) => { setClient({ id, name, type }); setF({ ...f, contactId: id }); reset(); }} />
            {client && <span className="muted" style={{ fontSize: 12.5 }}>{client.type === 'customer' ? 'Individual customer (B2C): individual prices apply; the request is followed here, not in the portal.' : 'B2B: the request also appears in their portal.'}</span>}</div>}
          <CountrySelect id="vw-p" label="Passport they travel on" value={f.passport} onChange={(v) => { setF({ ...f, passport: v }); reset(); }} />
          <CountrySelect id="vw-r" label="Country of residence" value={f.residence} onChange={(v) => { setF({ ...f, residence: v }); reset(); }} />
          <SelectField id="vw-pu" label="Purpose of travel" value={f.purpose} options={PURPOSES} onChange={(v) => { setF({ ...f, purpose: v }); reset(); }} />
          <TextField id="vw-td" label="Travel date (optional now)" type="date" value={f.travelDate} onChange={(v) => { setF({ ...f, travelDate: v }); reset(); }} />
        </div>
        <p className="hint">All travellers on one request share the same passport and residence. Travellers on another passport need a separate request.</p>
        {found && (askHolds || askAge) && <div className="vcard" style={{ marginTop: 8 }}>
          <h3>One more question changes what’s available</h3>
          {askHolds && <>
            <label className="chk"><input type="checkbox" checked={holds !== null} onChange={(e) => setHolds(e.target.checked ? [] : null)} />Answer: does the traveller hold a valid visa or residence of another country?</label>
            {holds !== null && <CountryPicker id="vw-h" label="Valid visas or residences held (leave empty if none)" countries={holds} withGroups={false} onChange={(c) => setHolds(c)} />}
          </>}
          {askAge && <TextField id="vw-age" label="Traveller’s age" value={f.age} onChange={(v) => setF({ ...f, age: v.replace(/\D/g, '') })} />}
        </div>}
        <div className="dlg-actions"><button className="btn primary" disabled={busy || !f.passport || !f.residence || (!!staff && !f.contactId)} onClick={find}>{busy && !pick ? 'Searching…' : found ? 'Search again' : 'Show available visas'}</button></div>
      </section>

      {found && <section className="sheet" style={{ marginTop: 16 }}>
        <h2>2. Destination and visa</h2>
        {found.blocked || !found.dests.length ? <div className="empty">No visa we handle matches this passport and residence{found.questions.length ? ' yet. Answer the question above and search again' : ''}. Send us a message if you need something else.</div> : found.dests.map((d) => (
          <div key={d.id} className="vcard">
            <h3>{d.name} <span className="muted" style={{ fontWeight: 400 }}>· {d.region}</span></h3>
            {d.notes && <p className="muted" style={{ whiteSpace: 'pre-wrap', marginTop: 0 }}>{d.notes}</p>}
            {d.result === 'notNeeded' ? <p style={{ margin: 0 }}><span className="badge">No visa needed</span> for this passport.</p>
              : d.result !== 'offered' ? <p style={{ margin: 0 }}><span className="badge b-amber">Contact us</span> Send us a message and we’ll advise.</p>
                : <>{d.offers.map((o) => (
                  <label key={o.id} className="chk" style={{ display: 'flex', padding: '6px 0' }}>
                    <input type="radio" name="vw-offer" checked={pick?.offer.id === o.id} onChange={() => setPick({ dest: d, offer: o })} />
                    <span><b>{o.name}</b> <span className="badge">{VISA_BADGE[o.type] ?? o.type}</span> · {money(o.price)} per traveller{o.procMax ? ` · ${o.procMin}–${o.procMax} working days` : ''}</span>
                  </label>))}
                  {d.unavailable.map((o) => <div key={o.id} className="muted" style={{ fontSize: 13.5 }}>{o.name}: {o.unavailable}</div>)}</>}
          </div>))}
        {pick && <div className="grid" style={{ marginTop: 8 }}>
          <TextField id="vw-rd" label="Return date (optional now)" type="date" value={go.returnDate} onChange={(v) => setGo({ ...go, returnDate: v })} />
          <label className="chk" style={{ alignSelf: 'end' }}><input type="checkbox" checked={go.express} onChange={(e) => setGo({ ...go, express: e.target.checked })} />Express, if available for this visa</label>
        </div>}
        {pick && <div className="dlg-actions"><button className="btn primary" disabled={busy} onClick={start}>{busy ? 'Starting…' : `Start the request: ${pick.offer.name}`}</button></div>}
      </section>}
    </>
  );
}
