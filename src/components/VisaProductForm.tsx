'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { api } from '@/lib/client';
import { COUNTRIES } from '@/lib/countries';
import {
  APPLY_VIA, isOnline, COND_ACTIONS, COND_FIELDS, COND_OPS, DUE_KINDS, EMPTY_REQ, ENTRIES, PURPOSES, REQ_KINDS, SECTIONS, VISA_TYPES, evaluateForm, fieldError, resolveReq, uid,
  type CheckStep, type Condition, type LibraryReq, type ProductReq, type ReqDef, type VisaProduct,
} from '@/lib/visa';
import type { Option } from '@/lib/types';
import { NumberField, SelectField, TextArea, TextField } from './Fields';
import { ActivityPanel } from './ActivityPanel';
import { ReqDefModal } from './VisaParts';
import { useToast } from './Toast';

type Draft = Omit<VisaProduct, 'id'>;
const TABS = [['details', 'Details'], ['reqs', 'Requirements'], ['conds', 'Conditions'], ['check', 'Our checklist'], ['preview', 'Preview']] as const;
const blank = (destId: string): Draft => ({
  destId, name: '', type: 'evisa', purposes: ['tourism'], entries: 'single', validityDays: 0, stayDays: 0, procMin: 0, procMax: 0, expressOn: false, expressHours: 0, expressFee: 0,
  price: 0, childPrice: null, childAge: 12, priceB2C: null, childPriceB2C: null, applyName: '', applyUrl: '', applyVia: 'auto', cost: 0, supplierId: '', passportMonths: 6, blankPages: 2, appointment: false, appointmentPlace: '', minLeadDays: 0, closures: [],
  agencies: { mode: 'all', ids: [] }, instructions: '', active: true, reqs: [], conditions: [], checklist: [],
});
const strip = (p: VisaProduct): Draft => { const { id: _i, ...rest } = p; void _i; return JSON.parse(JSON.stringify(rest)); };
const move = <T,>(a: T[], i: number, by: number) => { const b = [...a]; const j = i + by; if (j < 0 || j >= b.length) return b; [b[i], b[j]] = [b[j], b[i]]; return b; };

export function VisaProductForm({ initial, dest, library: lib0, suppliers, agencies, users, roles, costs, readOnly }: {
  initial?: VisaProduct; dest: { id: string; name: string }; library: LibraryReq[]; suppliers: Option[]; agencies: Option[];
  users: Option[]; roles: Option[]; costs: boolean; readOnly: boolean;
}) {
  const router = useRouter();
  const toast = useToast();
  const [p, setP] = useState(initial);
  const [saved, setSaved] = useState<Draft>(initial ? strip(initial) : blank(dest.id));
  const [f, setF] = useState<Draft>(initial ? strip(initial) : blank(dest.id));
  const [library, setLibrary] = useState(lib0);
  const [tab, setTab] = useState<string>('details');
  const [busy, setBusy] = useState(false);
  const [tick, setTick] = useState(0);
  const [ownEd, setOwnEd] = useState<{ key?: string; def: ReqDef; toLib: boolean } | null>(null);
  const dirty = JSON.stringify(f) !== JSON.stringify(saved);
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setF((x) => ({ ...x, [k]: v }));
  const libMap = useMemo(() => new Map(library.map((l) => [l.id, l])), [library]);
  const reqName = (r: ProductReq) => r.label || resolveReq(r, libMap)?.name || 'deleted requirement';
  const lock = readOnly;

  async function save() {
    setBusy(true);
    try {
      if (p) { const r = await api<VisaProduct>(`/api/visa-setup/products/${p.id}`, 'PATCH', f); setP(r); setSaved(strip(r)); setF(strip(r)); setTick((x) => x + 1); toast('Visa product saved.'); }
      else { const r = await api<VisaProduct>('/api/visa-setup/products', 'POST', f); toast('Visa product created.'); router.replace(`/visas/setup/products/${r.id}`); }
    } catch (e) { toast((e as Error).message, 'err'); } finally { setBusy(false); }
  }
  async function act(kind: 'duplicate' | 'delete') {
    if (!p) return;
    try {
      if (kind === 'delete') { if (!window.confirm(`Delete ${p.name}?`)) return; await api(`/api/visa-setup/products/${p.id}`, 'DELETE'); toast('Deleted.'); router.push(`/visas/setup/dests/${dest.id}`); }
      else { const r = await api<VisaProduct>(`/api/visa-setup/products/${p.id}/duplicate`, 'POST', {}); toast('Copied. The copy is switched off until you check it.'); router.push(`/visas/setup/products/${r.id}`); }
    } catch (e) { toast((e as Error).message, 'err'); }
  }
  const setReq = (i: number, x: Partial<ProductReq>) => set('reqs', f.reqs.map((r, j) => (j === i ? { ...r, ...x } : r)));
  const addLib = (id: string) => set('reqs', [...f.reqs, { key: uid(), reqId: id, own: null, required: true, hidden: false, section: libMap.get(id)?.kind === 'document' ? 'Documents' : 'Personal details', label: '', help: '', min: '', max: '', pattern: '' }]);
  const reqOpts: [string, string][] = f.reqs.map((r) => [r.key, reqName(r)]);
  const condFields: [string, string][] = [...COND_FIELDS.map(([k, l]) => [k, l] as [string, string]), ...f.reqs.map((r) => [`req:${r.key}`, `Answer: ${reqName(r)}`] as [string, string])];

  return (
    <>
      <div className="cp">
        <div className="crumbs"><Link className="crumb" href="/visas/setup">Visa setup</Link><span className="sep">/</span><Link className="crumb" href={`/visas/setup/dests/${dest.id}`}>{dest.name}</Link><span className="sep">/</span><span>{p ? p.name : 'New visa product'}</span></div>
        {!lock && <div className="cp-actions">
          {dirty && <span className="dirty">Unsaved changes</span>}
          <button className="btn primary" onClick={save} disabled={busy || (!!p && !dirty)}>{busy ? 'Saving…' : 'Save'}</button>
          {p && <><button className="btn" onClick={() => act('duplicate')} disabled={dirty}>Duplicate</button><button className="btn ghost" onClick={() => act('delete')}>Delete</button></>}
          {!p && <Link className="btn" href={`/visas/setup/dests/${dest.id}`}>Cancel</Link>}
        </div>}
        <div className="cp-tools"><div className="tabs" role="tablist">{TABS.map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} className={`tab ${tab === k ? 'on' : ''}`} onClick={() => setTab(k)}>{l}{k === 'reqs' ? ` (${f.reqs.length})` : k === 'conds' ? ` (${f.conditions.length})` : k === 'check' ? ` (${f.checklist.length})` : ''}</button>)}</div>
          {!f.active && <span className="badge">Off</span>}</div>
      </div>
      <div className="recpage">
        <div className="recmain">
          {tab === 'details' && <>
            <section className="sheet"><div className="grid">
              <TextField id="v-n" label="Name (e.g. 30-day tourist eVisa)" value={f.name} disabled={lock} onChange={(v) => set('name', v)} />
              <SelectField id="v-t" label="Visa type" value={f.type} disabled={lock} options={VISA_TYPES} onChange={(v) => set('type', v as Draft['type'])} />
              <div className="fld wide"><span>Purposes of travel</span><div className="chips">{PURPOSES.map(([k, l]) => <label key={k} className="chk"><input type="checkbox" disabled={lock} checked={f.purposes.includes(k)} onChange={(e) => set('purposes', e.target.checked ? [...f.purposes, k] : f.purposes.filter((x) => x !== k))} />{l}</label>)}</div></div>
              <SelectField id="v-e" label="Entries" value={f.entries} disabled={lock} options={ENTRIES} onChange={(v) => set('entries', v)} />
              <NumberField id="v-vd" label="Valid for (days, 0 = not set)" value={f.validityDays} disabled={lock} onChange={(v) => set('validityDays', v)} />
              <NumberField id="v-sd" label="Stay up to (days)" value={f.stayDays} disabled={lock} onChange={(v) => set('stayDays', v)} />
              <label className="tgl" style={{ alignSelf: 'end' }}><input type="checkbox" disabled={lock} checked={f.active} onChange={(e) => set('active', e.target.checked)} /> <span><b>On</b>: can be requested</span></label>
            </div></section>
            <section className="sheet"><h2>Processing and price</h2><div className="grid">
              <NumberField id="v-p1" label="Processing from (working days)" value={f.procMin} disabled={lock} onChange={(v) => set('procMin', v)} />
              <NumberField id="v-p2" label="Processing to (working days)" value={f.procMax} disabled={lock} onChange={(v) => set('procMax', v)} />
              <NumberField id="v-pr" label="Price per traveller to agencies and corporate (USD)" step="0.01" value={f.price} disabled={lock} onChange={(v) => set('price', v)} />
              <TextField id="v-cp" label="Child price (USD, blank = same)" value={f.childPrice == null ? '' : String(f.childPrice)} disabled={lock} onChange={(v) => set('childPrice', v.trim() === '' ? null : Number(v) || 0)} />
              <TextField id="v-pb" label="Price to individual customers (USD, blank = agency price)" value={f.priceB2C == null ? '' : String(f.priceB2C)} disabled={lock} onChange={(v) => set('priceB2C', v.trim() === '' ? null : Number(v) || 0)} />
              <TextField id="v-cb" label="Child price to individuals (blank = same)" value={f.childPriceB2C == null ? '' : String(f.childPriceB2C)} disabled={lock} onChange={(v) => set('childPriceB2C', v.trim() === '' ? null : Number(v) || 0)} />
              <NumberField id="v-ca" label="Child means under (age)" value={f.childAge} disabled={lock} onChange={(v) => set('childAge', v)} />
              {costs && <NumberField id="v-co" label="Our cost per traveller (embassy fee + supplier)" step="0.01" value={f.cost} disabled={lock} onChange={(v) => set('cost', v)} />}
              {costs && <SelectField id="v-su" label="Supplier (optional)" value={f.supplierId} disabled={lock} options={[['', 'None'], ...suppliers.map((s) => [s.id, s.name] as [string, string])]} onChange={(v) => set('supplierId', v)} />}
              <label className="tgl wide"><input type="checkbox" disabled={lock} checked={f.expressOn} onChange={(e) => set('expressOn', e.target.checked)} /> <span><b>Express</b> option</span></label>
              {f.expressOn && <><NumberField id="v-xh" label="Express within (hours)" value={f.expressHours} disabled={lock} onChange={(v) => set('expressHours', v)} />
                <NumberField id="v-xf" label="Express surcharge per traveller (USD)" step="0.01" value={f.expressFee} disabled={lock} onChange={(v) => set('expressFee', v)} /></>}
            </div>{costs && f.price > 0 && <p className="hint">Margin per traveller: ${(f.price - f.cost).toFixed(2)}.</p>}</section>
            {(() => {
              const via = f.applyVia === 'auto' ? (isOnline(f.type) ? 'online' : 'embassy') : f.applyVia;
              return (
                <section className="sheet"><h2>How we apply</h2><div className="grid">
                  <SelectField id="v-via" label="How we apply" value={f.applyVia} disabled={lock} options={[['auto', `By visa type (${isOnline(f.type) ? 'online' : 'embassy / VFS'})`], ...APPLY_VIA]} onChange={(v) => set('applyVia', v as Draft['applyVia'])} />
                  {via === 'provider' && <SelectField id="v-prov" label="Provider (one of your suppliers)" value={f.supplierId} disabled={lock} options={[['', 'Choose…'], ...suppliers.map((x) => [x.id, x.name] as [string, string])]} onChange={(v) => set('supplierId', v)} />}
                  <TextField id="v-an" label={via === 'online' ? 'Government portal (e.g. Thailand e-Visa official website)' : via === 'embassy' ? 'Embassy or VFS centre' : 'How we send it to them (e.g. their portal, email)'} value={f.applyName} disabled={lock} onChange={(v) => set('applyName', v)} />
                  <TextField id="v-au" label="Link (https://…)" value={f.applyUrl} disabled={lock} onChange={(v) => set('applyUrl', v)} />
                </div><p className="hint">Each request starts with this; your team can change it on the request. {via === 'provider' ? 'Through a provider: the booking line’s cost goes to that supplier.' : 'eVisa, eVOA, ETA and security approvals are applied online by default; other types at an embassy or VFS centre.'}</p></section>
              );
            })()}
            <section className="sheet"><h2>Passport and appointment</h2><div className="grid">
              <NumberField id="v-pm" label="Passport valid at least (months after return)" value={f.passportMonths} disabled={lock} onChange={(v) => set('passportMonths', v)} />
              <NumberField id="v-bp" label="Blank passport pages needed" value={f.blankPages} disabled={lock} onChange={(v) => set('blankPages', v)} />
              <label className="tgl"><input type="checkbox" disabled={lock} checked={f.appointment} onChange={(e) => set('appointment', e.target.checked)} /> <span>Needs an embassy, VFS or biometrics appointment</span></label>
              {f.appointment && <TextField id="v-ap" label="Where (embassy, VFS centre)" value={f.appointmentPlace} disabled={lock} onChange={(v) => set('appointmentPlace', v)} />}
            </div></section>
            <section className="sheet"><h2>Availability</h2><div className="grid">
              <NumberField id="v-ld" label="Minimum days before travel (0 = none)" value={f.minLeadDays} disabled={lock} onChange={(v) => set('minLeadDays', v)} />
              <SelectField id="v-am" label="Offered to" value={f.agencies.mode} disabled={lock} options={[['all', 'All agencies'], ['selected', 'Selected agencies only']]} onChange={(v) => set('agencies', { ...f.agencies, mode: v as 'all' | 'selected' })} />
              {f.agencies.mode === 'selected' && <div className="fld wide"><span>Agencies</span><div style={{ maxHeight: 180, overflow: 'auto' }}>{agencies.map((a) => (
                <label key={a.id} className="chk" style={{ display: 'flex' }}><input type="checkbox" disabled={lock} checked={f.agencies.ids.includes(a.id)} onChange={(e) => set('agencies', { ...f.agencies, ids: e.target.checked ? [...f.agencies.ids, a.id] : f.agencies.ids.filter((x) => x !== a.id) })} />{a.name}</label>))}</div></div>}
              <div className="fld wide"><span>Closed periods (no new requests, e.g. Hajj season, embassy holidays)</span>
                {f.closures.map((c, i) => (
                  <div key={i} className="vline">
                    <TextField id={`v-c1-${i}`} label="From" type="date" value={c.from} disabled={lock} onChange={(v) => set('closures', f.closures.map((x, j) => (j === i ? { ...x, from: v } : x)))} />
                    <TextField id={`v-c2-${i}`} label="To" type="date" value={c.to} disabled={lock} onChange={(v) => set('closures', f.closures.map((x, j) => (j === i ? { ...x, to: v } : x)))} />
                    <div className="grow"><TextField id={`v-c3-${i}`} label="Reason" value={c.note} disabled={lock} onChange={(v) => set('closures', f.closures.map((x, j) => (j === i ? { ...x, note: v } : x)))} /></div>
                    {!lock && <button className="btn ghost" onClick={() => set('closures', f.closures.filter((_, j) => j !== i))}>Remove</button>}
                  </div>))}
                {!lock && <div><button className="btn" onClick={() => set('closures', [...f.closures, { from: '', to: '', note: '' }])}>Add closed period</button></div>}
              </div>
            </div></section>
            <section className="sheet"><TextArea id="v-in" label="Instructions shown to agencies (forms to download, photo rules, anything to know)" rows={5} disabled={lock} value={f.instructions} onChange={(v) => set('instructions', v)} /></section>
          </>}

          {tab === 'reqs' && <section className="sheet">
            {f.reqs.length === 0 && <p className="muted" style={{ marginTop: 0 }}>No requirements yet. Add them from the library, or create one just for this product.</p>}
            {f.reqs.map((r, i) => { const def = resolveReq(r, libMap); return (
              <div key={r.key} className="vcard">
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                  <h3 style={{ margin: 0 }}><span className="reqno">{i + 1}</span>{reqName(r)}</h3>
                  <span className="badge">{REQ_KINDS.find(([k]) => k === def?.kind)?.[1] ?? '?'}</span>
                  <span className="muted" style={{ fontSize: 13 }}>{r.reqId ? 'from the library' : 'this product only'}{def?.scope === 'request' ? ' · once per request' : ''}</span>
                  {!lock && <span style={{ marginLeft: 'auto', display: 'flex', gap: 4 }}>
                    <button className="btn" aria-label="Move up" onClick={() => set('reqs', move(f.reqs, i, -1))}>↑</button><button className="btn" aria-label="Move down" onClick={() => set('reqs', move(f.reqs, i, 1))}>↓</button>
                    {!r.reqId && <button className="btn" onClick={() => setOwnEd({ key: r.key, def: r.own!, toLib: false })}>Edit</button>}
                    <button className="btn ghost" onClick={() => set('reqs', f.reqs.filter((_, j) => j !== i))}>Remove</button></span>}
                </div>
                <div className="vline">
                  <label className="chk"><input type="checkbox" disabled={lock} checked={r.required} onChange={(e) => setReq(i, { required: e.target.checked })} />Required</label>
                  <label className="chk"><input type="checkbox" disabled={lock} checked={r.hidden} onChange={(e) => setReq(i, { hidden: e.target.checked })} />Hidden unless a condition shows it</label>
                  <SelectField id={`rs-${r.key}`} label="Section" value={r.section} disabled={lock} options={[['', 'Other'], ...SECTIONS.map((s) => [s, s] as [string, string])]} onChange={(v) => setReq(i, { section: v })} />
                  <div className="grow"><TextField id={`rl-${r.key}`} label="Wording for this product (blank = library’s)" value={r.label} disabled={lock} onChange={(v) => setReq(i, { label: v })} /></div>
                </div>
                <details><summary className="muted" style={{ fontSize: 13 }}>Instructions and checks for this product</summary>
                  <div className="grid" style={{ marginTop: 8 }}>
                    <TextArea id={`rh-${r.key}`} label={`Instructions (blank = “${def?.help || 'none'}”)`} rows={2} value={r.help} disabled={lock} onChange={(v) => setReq(i, { help: v })} />
                    {def && def.kind !== 'document' && def.kind !== 'choice' && def.kind !== 'yesno' && <>
                      <TextField id={`rn-${r.key}`} label={def.kind === 'date' ? 'Earliest date' : def.kind === 'text' ? 'Fewest characters' : 'Lowest'} type={def.kind === 'date' ? 'date' : 'text'} value={r.min} disabled={lock} onChange={(v) => setReq(i, { min: v })} />
                      <TextField id={`rx-${r.key}`} label={def.kind === 'date' ? 'Latest date' : def.kind === 'text' ? 'Most characters' : 'Highest'} type={def.kind === 'date' ? 'date' : 'text'} value={r.max} disabled={lock} onChange={(v) => setReq(i, { max: v })} />
                      {def.kind === 'text' && <TextField id={`rp-${r.key}`} label="Format pattern" value={r.pattern} disabled={lock} onChange={(v) => setReq(i, { pattern: v })} />}
                    </>}
                  </div>
                </details>
              </div>); })}
            {!lock && <div className="vline">
              <label className="fld grow"><span>Add from the library</span>
                <select value="" onChange={(e) => e.target.value && addLib(e.target.value)}><option value="">Choose…</option>
                  {library.filter((l) => !f.reqs.some((r) => r.reqId === l.id)).map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></label>
              <button className="btn" onClick={() => setOwnEd({ def: { ...EMPTY_REQ }, toLib: false })}>New requirement here</button>
            </div>}
          </section>}

          {tab === 'conds' && <section className="sheet">
            <p className="hint" style={{ marginTop: 0 }}>Each condition: <b>if</b> these lines are true, <b>then</b> do these things. They apply live on the portal form, traveller by traveller. Example: if Age is under 18, then make “Birth certificate” required.</p>
            {f.conditions.map((c, i) => <CondCard key={c.id} c={c} n={i + 1} lock={lock} fields={condFields} reqs={reqOpts}
              onChange={(x) => set('conditions', f.conditions.map((y, j) => (j === i ? x : y)))} onRemove={() => set('conditions', f.conditions.filter((_, j) => j !== i))} />)}
            {!lock && <button className="btn" onClick={() => set('conditions', [...f.conditions, { id: uid(), join: 'and', note: '', when: [{ field: 'age', op: 'lt', value: '18' }], then: [{ action: 'require', target: f.reqs[0]?.key ?? '', value: '' }] }])}>Add condition</button>}
          </section>}

          {tab === 'check' && <section className="sheet">
            <p className="hint" style={{ marginTop: 0 }}>Steps our team ticks on every request for this product. Agencies never see them. A step with a due date and Follow-up on goes to the dashboard follow-ups and the calendar (from build 11.2, when requests arrive).</p>
            {f.checklist.map((s, i) => <StepRow key={s.id} s={s} lock={lock} users={users} roles={roles} first={i === 0}
              onChange={(x) => set('checklist', f.checklist.map((y, j) => (j === i ? x : y)))} onRemove={() => set('checklist', f.checklist.filter((_, j) => j !== i))}
              onUp={() => set('checklist', move(f.checklist, i, -1))} onDown={() => set('checklist', move(f.checklist, i, 1))} />)}
            {!lock && <button className="btn" onClick={() => set('checklist', [...f.checklist, { id: uid(), title: '', due: 'none', days: 0, who: 'assigned', whoId: '', followUp: true }])}>Add step</button>}
          </section>}

          {tab === 'preview' && <Preview f={f} libMap={libMap} />}
        </div>
        {p ? <ActivityPanel model="visaproduct" id={p.id} refreshKey={tick} /> : <aside className="chatter"><h3>Activity</h3><p className="muted" style={{ margin: 0 }}>Nothing is saved until you select Save.</p></aside>}
      </div>
      {ownEd && <ReqDefModal title={ownEd.key ? 'Edit requirement' : 'New requirement for this product'} initial={ownEd.def} onClose={() => setOwnEd(null)}
        extra={!ownEd.key ? <label className="chk" style={{ marginTop: 12 }}><input type="checkbox" checked={ownEd.toLib} onChange={(e) => setOwnEd({ ...ownEd, toLib: e.target.checked })} />Also save it to the library, to reuse on other products</label> : undefined}
        onSave={async (def) => {
          try {
            if (ownEd.key) { set('reqs', f.reqs.map((r) => (r.key === ownEd.key ? { ...r, own: def } : r))); }
            else if (ownEd.toLib) { const l = await api<LibraryReq>('/api/visa-setup/reqs', 'POST', def); setLibrary([...library, l].sort((a, b) => a.name.localeCompare(b.name))); set('reqs', [...f.reqs, { key: uid(), reqId: l.id, own: null, required: true, hidden: false, section: def.kind === 'document' ? 'Documents' : 'Personal details', label: '', help: '', min: '', max: '', pattern: '' }]); }
            else set('reqs', [...f.reqs, { key: uid(), reqId: '', own: def, required: true, hidden: false, section: def.kind === 'document' ? 'Documents' : 'Personal details', label: '', help: '', min: '', max: '', pattern: '' }]);
            setOwnEd(null);
          } catch (e) { toast((e as Error).message, 'err'); }
        }} />}
    </>
  );
}

function CondCard({ c, n, lock, fields, reqs, onChange, onRemove }: { c: Condition; n: number; lock: boolean; fields: [string, string][]; reqs: [string, string][]; onChange: (c: Condition) => void; onRemove: () => void }) {
  const w = (i: number, x: Partial<Condition['when'][number]>) => onChange({ ...c, when: c.when.map((y, j) => (j === i ? { ...y, ...x } : y)) });
  const t = (i: number, x: Partial<Condition['then'][number]>) => onChange({ ...c, then: c.then.map((y, j) => (j === i ? { ...y, ...x } : y)) });
  return (
    <div className="vcard">
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}><h3 style={{ margin: 0 }}>Condition {n}</h3>
        {c.when.length > 1 && <SelectField id={`cj-${c.id}`} label="" value={c.join} disabled={lock} options={[['and', 'All lines true (and)'], ['or', 'Any line true (or)']]} onChange={(v) => onChange({ ...c, join: v as 'and' | 'or' })} />}
        {!lock && <button className="btn ghost" style={{ marginLeft: 'auto' }} onClick={onRemove}>Delete condition</button>}</div>
      {c.when.map((x, i) => (
        <div key={i} className="vline">
          <b style={{ minWidth: 34 }}>{i === 0 ? 'If' : c.join === 'or' ? 'or' : 'and'}</b>
          <div className="grow"><SelectField id={`cw-${c.id}-${i}`} label="" value={x.field} disabled={lock} options={fields} onChange={(v) => w(i, { field: v })} /></div>
          <SelectField id={`co-${c.id}-${i}`} label="" value={x.op} disabled={lock} options={COND_OPS} onChange={(v) => w(i, { op: v as Condition['when'][number]['op'] })} />
          {x.op !== 'empty' && x.op !== 'notEmpty' && <TextField id={`cv-${c.id}-${i}`} label="" placeholder={x.op === 'in' || x.op === 'notIn' ? 'values, comma separated' : x.field === 'nationality' || x.field === 'residence' ? 'e.g. LB' : 'value'} value={x.value} disabled={lock} onChange={(v) => w(i, { value: v })} />}
          {!lock && c.when.length > 1 && <button className="btn ghost" aria-label="Remove line" onClick={() => onChange({ ...c, when: c.when.filter((_, j) => j !== i) })}>×</button>}
        </div>))}
      {!lock && <button className="btn" onClick={() => onChange({ ...c, when: [...c.when, { field: 'age', op: 'is', value: '' }] })}>Add “if” line</button>}
      {c.then.map((x, i) => (
        <div key={i} className="vline">
          <b style={{ minWidth: 34 }}>{i === 0 ? 'Then' : 'and'}</b>
          <SelectField id={`ta-${c.id}-${i}`} label="" value={x.action} disabled={lock} options={COND_ACTIONS} onChange={(v) => t(i, { action: v as Condition['then'][number]['action'] })} />
          {['require', 'optional', 'hide', 'show'].includes(x.action) && <div className="grow"><SelectField id={`tt-${c.id}-${i}`} label="" value={x.target} disabled={lock} options={[['', 'Choose the requirement…'], ...reqs]} onChange={(v) => t(i, { target: v })} /></div>}
          {['surcharge', 'warn', 'block'].includes(x.action) && <div className="grow"><TextField id={`tv-${c.id}-${i}`} label="" placeholder={x.action === 'surcharge' ? 'amount in USD' : 'message the agency sees'} value={x.value} disabled={lock} onChange={(v) => t(i, { value: v })} /></div>}
          {!lock && c.then.length > 1 && <button className="btn ghost" aria-label="Remove line" onClick={() => onChange({ ...c, then: c.then.filter((_, j) => j !== i) })}>×</button>}
        </div>))}
      {!lock && <button className="btn" onClick={() => onChange({ ...c, then: [...c.then, { action: 'warn', target: '', value: '' }] })}>Add “then” line</button>}
      <TextField id={`cn-${c.id}`} label="Note (internal)" value={c.note} disabled={lock} onChange={(v) => onChange({ ...c, note: v })} />
    </div>
  );
}

function StepRow({ s, lock, users, roles, first, onChange, onRemove, onUp, onDown }: { s: CheckStep; lock: boolean; users: Option[]; roles: Option[]; first: boolean; onChange: (s: CheckStep) => void; onRemove: () => void; onUp: () => void; onDown: () => void }) {
  const up = (x: Partial<CheckStep>) => onChange({ ...s, ...x });
  return (
    <div className="vcard"><div className="vline">
      <div className="grow"><TextField id={`ss-${s.id}`} label="Step" placeholder="e.g. Book VFS appointment" value={s.title} disabled={lock} onChange={(v) => up({ title: v })} /></div>
      <SelectField id={`sd-${s.id}`} label="Due" value={s.due} disabled={lock} options={DUE_KINDS.filter(([k]) => !(first && k === 'afterPrevious'))} onChange={(v) => up({ due: v as CheckStep['due'] })} />
      {s.due !== 'none' && <NumberField id={`sn-${s.id}`} label="Days" value={s.days} disabled={lock} onChange={(v) => up({ days: v })} />}
      <SelectField id={`sw-${s.id}`} label="Who" value={s.who} disabled={lock} options={[['assigned', 'Staff assigned to the request'], ['user', 'A person'], ['role', 'Anyone with a role']]} onChange={(v) => up({ who: v as CheckStep['who'], whoId: '' })} />
      {s.who === 'user' && <SelectField id={`su-${s.id}`} label="Person" value={s.whoId} disabled={lock} options={[['', 'Choose…'], ...users.map((u) => [u.id, u.name] as [string, string])]} onChange={(v) => up({ whoId: v })} />}
      {s.who === 'role' && <SelectField id={`sr-${s.id}`} label="Role" value={s.whoId} disabled={lock} options={[['', 'Choose…'], ...roles.map((u) => [u.id, u.name] as [string, string])]} onChange={(v) => up({ whoId: v })} />}
      <label className="chk" title={s.due === 'none' ? 'Needs a due date' : ''}><input type="checkbox" disabled={lock || s.due === 'none'} checked={s.followUp && s.due !== 'none'} onChange={(e) => up({ followUp: e.target.checked })} />Follow-up and calendar</label>
      {!lock && <span style={{ display: 'flex', gap: 4 }}><button className="btn" aria-label="Move up" onClick={onUp}>↑</button><button className="btn" aria-label="Move down" onClick={onDown}>↓</button><button className="btn ghost" onClick={onRemove}>Remove</button></span>}
    </div></div>
  );
}

function Preview({ f, libMap }: { f: Draft; libMap: Map<string, LibraryReq> }) {
  const [ctx, setCtx] = useState({ age: '30', gender: 'm', nationality: 'LB', residence: 'LB', purpose: f.purposes[0] ?? 'tourism', stayDays: '7', travellers: '1', daysToTravel: '30' });
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const n = (v: string) => (v === '' ? null : Number(v));
  const r = evaluateForm(f.reqs, f.conditions, libMap, { age: n(ctx.age), gender: ctx.gender, nationality: ctx.nationality, residence: ctx.residence, purpose: ctx.purpose, stayDays: n(ctx.stayDays), travellers: n(ctx.travellers), daysToTravel: n(ctx.daysToTravel) }, answers);
  const shown = r.items.filter((i) => i.visible);
  const sections = [...new Set(shown.map((i) => i.section))];
  const child = f.childPrice != null && Number(ctx.age) < f.childAge;
  const C = COUNTRIES.map(([c, nm]) => [c, nm] as [string, string]);
  return (
    <>
      <section className="sheet"><h2>Test traveller</h2><div className="grid g4">
        <TextField id="pv-a" label="Age" value={ctx.age} onChange={(v) => setCtx({ ...ctx, age: v.replace(/\D/g, '') })} />
        <SelectField id="pv-g" label="Gender" value={ctx.gender} options={[['m', 'Male'], ['f', 'Female']]} onChange={(v) => setCtx({ ...ctx, gender: v })} />
        <SelectField id="pv-n" label="Nationality" value={ctx.nationality} options={C} onChange={(v) => setCtx({ ...ctx, nationality: v })} />
        <SelectField id="pv-r" label="Residence" value={ctx.residence} options={C} onChange={(v) => setCtx({ ...ctx, residence: v })} />
        <SelectField id="pv-p" label="Purpose" value={ctx.purpose} options={PURPOSES} onChange={(v) => setCtx({ ...ctx, purpose: v })} />
        <TextField id="pv-s" label="Stay (days)" value={ctx.stayDays} onChange={(v) => setCtx({ ...ctx, stayDays: v.replace(/\D/g, '') })} />
        <TextField id="pv-t" label="Travellers" value={ctx.travellers} onChange={(v) => setCtx({ ...ctx, travellers: v.replace(/\D/g, '') })} />
        <TextField id="pv-d" label="Days until travel" value={ctx.daysToTravel} onChange={(v) => setCtx({ ...ctx, daysToTravel: v.replace(/\D/g, '') })} />
      </div></section>
      <section className="sheet" style={{ marginTop: 16 }}>
        <h2>What the agency sees</h2>
        <div className="vprev">
          <div><b>{f.name || 'Visa product'}</b> · ${child ? f.childPrice : f.price}{child ? ' (child)' : ''}{r.surcharge ? ` + $${r.surcharge} surcharge` : ''}{f.procMax ? ` · ${f.procMin}–${f.procMax} working days` : ''}</div>
          {f.instructions && <p className="muted" style={{ whiteSpace: 'pre-wrap' }}>{f.instructions}</p>}
          {r.blocks.map((b, i) => <div key={i} className="vblock">{b}</div>)}
          {r.warnings.map((w, i) => <div key={i} className="vwarn">{w}</div>)}
          {sections.map((s) => <div key={s}><h3>{s}</h3>{shown.filter((i) => i.section === s).map((i) => {
            const v = answers[i.key] ?? '', err = i.def.kind === 'document' ? '' : fieldError(i.def, v, i.required);
            const put = (x: string) => setAnswers({ ...answers, [i.key]: x });
            return (
              <label key={i.key} className="fld" style={{ marginBottom: 10 }}>
                <span><span className="reqno">{i.n}</span>{i.label}{i.required && <span className="req-star"> *</span>}{i.def.scope === 'request' && <span className="muted"> (once for the request)</span>}</span>
                {i.def.kind === 'document' ? <input type="file" disabled /> : i.def.kind === 'choice' ? <select value={v} onChange={(e) => put(e.target.value)}><option value="">Choose…</option>{i.def.options.map((o) => <option key={o}>{o}</option>)}</select>
                  : i.def.kind === 'yesno' ? <select value={v} onChange={(e) => put(e.target.value)}><option value="">Choose…</option><option value="yes">Yes</option><option value="no">No</option></select>
                  : <input type={i.def.kind === 'date' ? 'date' : i.def.kind === 'number' ? 'number' : 'text'} value={v} onChange={(e) => put(e.target.value)} />}
                {i.def.kind === 'document' && <span className="muted" style={{ fontSize: 12.5 }}>{i.def.formats.join(', ').toUpperCase()}, up to {i.def.maxMb} MB{i.def.maxFiles > 1 ? `, ${i.def.maxFiles} files` : ''}</span>}
                {i.help && <span className="muted" style={{ fontSize: 12.5 }}>{i.help}</span>}
                {err && v && <span className="fld-err">{err}</span>}
              </label>); })}</div>)}
          {!shown.length && <p className="muted">No requirements shown for this traveller.</p>}
        </div>
        <p className="hint">Change the test traveller or the answers to see conditions apply. Uploads are disabled in the preview. Rule changes for a passport (extra or removed requirements) apply on top of this in the portal.</p>
      </section>
    </>
  );
}
