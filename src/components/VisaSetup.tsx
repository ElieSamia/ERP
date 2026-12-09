'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/client';
import { COUNTRIES, REGION_COUNTRIES, countryName } from '@/lib/countries';
import { EMPTY_REQ, PURPOSES, PROFILE_FIELDS, REGIONS, REQ_KINDS, RESULTS, VISA_BADGE, type Group, type LibraryReq, type ReqDef, type VisaProduct } from '@/lib/visa';
import type { DestRow, Matrix, TestRow, VisaSettings } from '@/lib/visadb';
import type { ImportSummary } from '@/lib/visaxlsx';
import type { Option } from '@/lib/types';
import { CountryPicker, CountrySelect } from './CountryPicker';
import { NumberField, SelectField, TextField } from './Fields';
import { Modal } from './Modal';
import { ReqDefModal, resultBadge, resultLabel } from './VisaParts';
import { useToast } from './Toast';

export type SetupData = { dests: DestRow[]; library: LibraryReq[]; groups: Group[]; settings: VisaSettings };
const TABS = [['destinations', 'Destinations'], ['matrix', 'Eligibility matrix'], ['tester', 'Rule tester'], ['library', 'Requirement library'], ['groups', 'Country groups'], ['transfer', 'Import, export and settings']] as const;
const lbl = (l: readonly (readonly [string, string])[], k: string) => l.find(([x]) => x === k)?.[1] ?? k;

export function VisaSetup({ initial, tab: tab0, agencies, readOnly }: { initial: SetupData; tab: string; agencies: Option[]; readOnly: boolean }) {
  const router = useRouter();
  const toast = useToast();
  const [data, setData] = useState(initial);
  const [tab, setTab] = useState(TABS.some(([k]) => k === tab0) ? tab0 : 'destinations');
  const reload = useCallback(async () => setData(await api<SetupData>('/api/visa-setup/data')), []);
  const go = (t: string) => { setTab(t); window.history.replaceState(null, '', `/visas/setup?tab=${t}`); };
  const fail = (e: unknown) => toast((e as Error).message, 'err');
  return (
    <>
      <div className="cp">
        <div className="crumbs"><h1 style={{ fontSize: 'inherit' }}>Visa setup</h1></div>
        <div className="cp-tools"><div className="tabs" role="tablist">{TABS.map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} className={`tab ${tab === k ? 'on' : ''}`} onClick={() => go(k)}>{l}</button>)}</div></div>
      </div>
      {tab === 'destinations' && <Destinations data={data} readOnly={readOnly} onAdded={(id) => router.push(`/visas/setup/dests/${id}`)} fail={fail} />}
      {tab === 'matrix' && <MatrixTab data={data} readOnly={readOnly} reload={reload} fail={fail} />}
      {tab === 'tester' && <Tester data={data} agencies={agencies} fail={fail} />}
      {tab === 'library' && <Library data={data} readOnly={readOnly} reload={reload} fail={fail} />}
      {tab === 'groups' && <Groups data={data} readOnly={readOnly} reload={reload} fail={fail} />}
      {tab === 'transfer' && <Transfer readOnly={readOnly} reload={reload} fail={fail} retention={data.settings.retentionDays} />}
    </>
  );
}

type Fail = (e: unknown) => void;

function Destinations({ data, readOnly, onAdded, fail }: { data: SetupData; readOnly: boolean; onAdded: (id: string) => void; fail: Fail }) {
  const [adding, setAdding] = useState(false);
  const [f, setF] = useState({ region: '', country: '' });
  const [q, setQ] = useState('');
  const [reg, setReg] = useState('');
  const [clone, setClone] = useState<{ from: DestRow; region: string; country: string } | null>(null);
  const taken = new Set(data.dests.map((x) => x.country));
  const choices = f.region ? (REGION_COUNTRIES[f.region] ?? []).filter((c) => !taken.has(c)).map((c) => [c, countryName(c)] as [string, string]).sort((a, b) => a[1].localeCompare(b[1])) : [];
  const match = (x: DestRow) => (!q || x.name.toLowerCase().includes(q.toLowerCase())) && (!reg || (x.region || 'No region') === reg);
  const regions = [...REGIONS, 'No region'].filter((r) => data.dests.some((x) => (x.region || 'No region') === r));
  const open = (region = reg) => { setF({ region: region && region !== 'No region' ? region : '', country: '' }); setAdding(true); };
  return (
    <>
      <div className="cp-tools" style={{ marginBottom: 12, flexWrap: 'wrap', gap: 8 }}>
        <div className="chips" role="group" aria-label="Region">
          <button className={`chip ${!reg ? 'on' : ''}`} onClick={() => setReg('')}>All regions ({data.dests.length})</button>
          {regions.map((r) => <button key={r} className={`chip ${reg === r ? 'on' : ''}`} onClick={() => setReg(r)}>{r} ({data.dests.filter((x) => (x.region || 'No region') === r).length})</button>)}
        </div>
        <input type="search" placeholder="Search destinations" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search destinations" />
        {!readOnly && <button className="btn primary" style={{ marginLeft: 'auto' }} onClick={() => open()}>Add destination</button>}
      </div>
      {data.dests.length === 0 ? <div className="empty">No destinations yet. Choose Add destination: pick the region, then the country.</div> : !data.dests.some(match) ? <div className="empty">No destinations match.</div> : (
        <div className="table-wrap"><table>
          <thead><tr><th>Destination</th><th>Visa types offered</th><th className="num">Products</th><th className="num">Rules</th><th>Status</th>{!readOnly && <th />}</tr></thead>
          {regions.filter((r) => data.dests.some((x) => match(x) && (x.region || 'No region') === r)).map((r) => (
            <tbody key={r}>
              <tr className="grp-row"><th colSpan={readOnly ? 5 : 6}>{r}{!readOnly && r !== 'No region' && <button className="btn ghost" style={{ marginLeft: 8, padding: '2px 8px' }} onClick={() => open(r)}>+ Add in {r}</button>}</th></tr>
              {data.dests.filter((x) => match(x) && (x.region || 'No region') === r).map((x) => (
                <tr key={x.id}><td><Link href={`/visas/setup/dests/${x.id}`}><strong>{x.name}</strong></Link></td>
                  <td>{x.types.map((t) => <span key={t} className="badge" style={{ marginRight: 4 }}>{VISA_BADGE[t] ?? t}</span>)}</td>
                  <td className="num">{x.products}</td><td className="num">{x.rules || <span className="badge b-amber" title="Without rules, no agency sees it">0</span>}</td>
                  <td>{x.active ? <span className="badge b-green">On</span> : <span className="badge">Off</span>}</td>
                  {!readOnly && <td className="num"><button className="btn" title="Copy to another country with all products and rules" onClick={() => setClone({ from: x, region: x.region, country: '' })}>Clone</button></td>}</tr>))}
            </tbody>))}
        </table></div>
      )}
      <p className="hint">A destination appears in the portal only when it’s on, has an active visa product, and a rule in the Eligibility matrix offers it to the traveller’s passport and residence.</p>
      {clone && (() => {
        const opts = clone.region ? (REGION_COUNTRIES[clone.region] ?? []).filter((c) => !taken.has(c)).map((c) => [c, countryName(c)] as [string, string]).sort((a, b) => a[1].localeCompare(b[1])) : [];
        return (
          <Modal title={`Clone ${clone.from.name}`} onClose={() => setClone(null)}>
            <div className="grid">
              <SelectField id="cl-r" label="1. Region" value={clone.region} options={[['', 'Choose the region…'], ...REGIONS.map((r) => [r, r] as [string, string])]} onChange={(v) => setClone({ ...clone, region: v, country: '' })} />
              <SelectField id="cl-c" label="2. New country" value={clone.country} disabled={!clone.region} options={[['', !clone.region ? 'Choose the region first' : opts.length ? 'Choose the country…' : 'All countries here are added'], ...opts]} onChange={(v) => setClone({ ...clone, country: v })} />
            </div>
            <p className="hint">Copies {clone.from.products} visa product{clone.from.products === 1 ? '' : 's'} (requirements, conditions, checklists) and {clone.from.rules} rule{clone.from.rules === 1 ? '' : 's'}. Adjust what differs afterwards.</p>
            <div className="dlg-actions"><button className="btn" onClick={() => setClone(null)}>Cancel</button>
              <button className="btn primary" disabled={!clone.country} onClick={async () => { try { const r = await api<{ id: string }>(`/api/visa-setup/dests/${clone.from.id}/duplicate`, 'POST', { country: clone.country }); onAdded(r.id); } catch (e) { fail(e); } }}>Clone</button></div>
          </Modal>
        );
      })()}
      {adding && (
        <Modal title="Add destination" onClose={() => setAdding(false)}>
          <div className="grid">
            <SelectField id="nd-r" label="1. Region" value={f.region} options={[['', 'Choose the region…'], ...REGIONS.map((r) => [r, r] as [string, string])]} onChange={(v) => setF({ region: v, country: '' })} />
            <SelectField id="nd-c" label="2. Country" value={f.country} disabled={!f.region}
              options={[['', !f.region ? 'Choose the region first' : choices.length ? 'Choose the country…' : 'All countries here are added'], ...choices]} onChange={(v) => setF({ ...f, country: v })} />
          </div>
          <div className="dlg-actions"><button className="btn" onClick={() => setAdding(false)}>Cancel</button>
            <button className="btn primary" disabled={!f.country} onClick={async () => { try { const r = await api<{ id: string }>('/api/visa-setup/dests', 'POST', { ...f, active: true, notes: '' }); onAdded(r.id); } catch (e) { fail(e); } }}>Add</button></div>
        </Modal>
      )}
    </>
  );
}

/* ---------------- matrix ---------------- */
function MatrixTab({ data, readOnly, reload, fail }: { data: SetupData; readOnly: boolean; reload: () => Promise<void>; fail: Fail }) {
  const toast = useToast();
  const [res, setRes] = useState(data.settings.defaultResidence || 'LB');
  const [m, setM] = useState<Matrix | null>(null);
  const [addP, setAddP] = useState('');
  const [cell, setCell] = useState<{ passport: string; destId: string } | null>(null);
  const load = useCallback(() => api<Matrix>(`/api/visa-setup/matrix?residence=${res}`).then(setM).catch(fail), [res, fail]);
  useEffect(() => { load(); }, [load]);
  const saveSettings = async (x: Partial<VisaSettings>) => { try { await api('/api/visa-setup/settings', 'POST', x); await reload(); await load(); } catch (e) { fail(e); } };
  const blocked = data.settings.blocked;
  return (
    <>
      <div className="cp-tools" style={{ marginBottom: 12, alignItems: 'flex-end' }}>
        <CountrySelect id="mx-res" label="Country of residence" value={res} extra={[['same', 'Living in their passport country']]} onChange={setRes} />
        {!readOnly && res !== 'same' && res !== data.settings.defaultResidence && <button className="btn" onClick={() => saveSettings({ defaultResidence: res })}>Make this the default</button>}
        {!readOnly && <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end', marginLeft: 'auto' }}>
          <CountrySelect id="mx-add" label="Add a passport row" value={addP} onChange={setAddP} />
          <button className="btn" disabled={!addP} onClick={async () => { await saveSettings({ gridPassports: [...new Set([...data.settings.gridPassports, addP])] }); setAddP(''); }}>Add row</button>
        </div>}
      </div>
      {!m ? <p className="muted">Loading…</p> : m.dests.length === 0 ? <div className="empty">Add a destination first.</div> : m.passports.length === 0 ? <div className="empty">No passports yet. Add a passport row, or a rule naming passports on a destination.</div> : (
        <div className="table-wrap vmatrix"><table>
          <thead><tr><th>Passport</th>{m.dests.map((x) => <th key={x.id}><Link href={`/visas/setup/dests/${x.id}?tab=rules`}>{x.name}</Link></th>)}</tr></thead>
          <tbody>{m.passports.map((p) => (
            <tr key={p} className={blocked.includes(p) ? 'off' : ''}>
              <th scope="row">{countryName(p)}{blocked.includes(p) && <span className="badge b-red" style={{ marginLeft: 6 }}>Switched off</span>}</th>
              {m.dests.map((x) => { const c = m.cells[p][x.id]; return (
                <td key={x.id}><button className="vcell" disabled={readOnly || blocked.includes(p)} title={c.depends ? 'Another rule may apply once the extra question is answered (see the Rule tester)' : 'Change who can apply'} onClick={() => setCell({ passport: p, destId: x.id })}>
                  {resultBadge(c.result, c.types)}{c.depends && <sup aria-label="depends on an extra question"> ?</sup>}</button></td>); })}
            </tr>))}
          </tbody></table></div>
      )}
      <p className="hint">Each cell is decided by the most specific rule: passport + residence + condition beats passport + residence, which beats passport + any residence. Click a cell to set this exact case. “?” means a rule with an extra question (held visa, age, purpose…) could change the answer.</p>
      <section className="sheet" style={{ marginTop: 16 }}>
        <h2>Passports we don’t handle at all</h2>
        <p className="hint" style={{ marginTop: 0 }}>Switched-off passports see no destination, whatever the rules say. Switch one back on to restore its rules.</p>
        <CountryPicker id="mx-block" label="Switched-off passports" countries={blocked} withGroups={false} disabled={readOnly} onChange={(c) => saveSettings({ blocked: c })} />
      </section>
      {cell && <QuickRule passport={cell.passport} destId={cell.destId} residence={res} current={m?.cells[cell.passport]?.[cell.destId]} onClose={() => setCell(null)}
        onSaved={async () => { setCell(null); toast('Rule saved.'); await reload(); await load(); }} fail={fail} />}
    </>
  );
}

function QuickRule({ passport, destId, residence, current, onClose, onSaved, fail }: { passport: string; destId: string; residence: string; current?: Matrix['cells'][string][string]; onClose: () => void; onSaved: () => void; fail: Fail }) {
  const [dest, setDest] = useState<{ dest: { name: string }; products: VisaProduct[] } | null>(null);
  const [pick, setPick] = useState<string[]>(current?.productIds ?? []);
  const [result, setResult] = useState<string>(current && current.result !== 'none' ? current.result : 'offered');
  const [scope, setScope] = useState<'res' | 'any'>(residence === 'same' ? 'res' : 'res');
  useEffect(() => { api<{ dest: { name: string }; products: VisaProduct[] }>(`/api/visa-setup/dests/${destId}`).then(setDest).catch(fail); }, [destId, fail]);
  const resWord = residence === 'same' ? 'living in their passport country' : `living in ${countryName(residence)}`;
  return (
    <Modal title={`${countryName(passport)} passport → ${dest?.dest.name ?? '…'}`} onClose={onClose}>
      <p className="muted" style={{ marginTop: 0 }}>Now: {current ? resultLabel(current.result) : 'No rule'}. This saves one exact rule for this passport; broader rules stay as they are.</p>
      <div className="grid one">
        <SelectField id="qr-res" label="Result" value={result} options={RESULTS} onChange={setResult} />
        <div className="fld"><span>Applies to</span>
          <label className="chk"><input type="radio" name="qr-scope" checked={scope === 'res'} onChange={() => setScope('res')} />Only travellers {resWord}</label>
          <label className="chk"><input type="radio" name="qr-scope" checked={scope === 'any'} onChange={() => setScope('any')} />Any country of residence</label>
        </div>
        {result === 'offered' && <div className="fld"><span>Products offered</span>
          {!dest ? <span className="muted">Loading…</span> : dest.products.length === 0 ? <span className="muted">This destination has no visa products yet.</span> : dest.products.map((p) => (
            <label key={p.id} className="chk"><input type="checkbox" checked={pick.includes(p.id)} onChange={(e) => setPick(e.target.checked ? [...pick, p.id] : pick.filter((x) => x !== p.id))} />{p.name} <span className="muted">({VISA_BADGE[p.type]}{p.active ? '' : ', off'})</span></label>))}
        </div>}
      </div>
      <div className="dlg-actions"><Link className="btn" href={`/visas/setup/dests/${destId}?tab=rules`}>All rules of this destination</Link><button className="btn" onClick={onClose}>Cancel</button>
        <button className="btn primary" onClick={async () => { try { await api('/api/visa-setup/rules/quick', 'POST', { destId, passport, residence: scope === 'any' ? 'any' : residence, productIds: pick, result }); onSaved(); } catch (e) { fail(e); } }}>Save</button></div>
    </Modal>
  );
}

/* ---------------- tester ---------------- */
function Tester({ data, agencies, fail }: { data: SetupData; agencies: Option[]; fail: Fail }) {
  const [f, setF] = useState({ passport: 'LB', residence: data.settings.defaultResidence || 'LB', holds: [] as string[], holdsKnown: false, age: '', purpose: '', permit: '', agencyId: '', travelDate: '' });
  const [r, setR] = useState<{ blocked: boolean; rows: TestRow[] } | null>(null);
  const run = async () => {
    try {
      setR(await api('/api/visa-setup/test', 'POST', {
        passport: f.passport, residence: f.residence, holds: f.holdsKnown ? f.holds : null, age: f.age === '' ? null : Number(f.age), purpose: f.purpose || null,
        permitMonths: f.permit === '' ? null : Number(f.permit), agencyId: f.agencyId, travelDate: f.travelDate,
      }));
    } catch (e) { fail(e); }
  };
  return (
    <>
      <section className="sheet">
        <div className="grid g4">
          <CountrySelect id="t-p" label="Passport" value={f.passport} onChange={(v) => setF({ ...f, passport: v })} />
          <CountrySelect id="t-r" label="Country of residence" value={f.residence} onChange={(v) => setF({ ...f, residence: v })} />
          <SelectField id="t-pu" label="Purpose (optional)" value={f.purpose} options={[['', 'Not asked'], ...PURPOSES]} onChange={(v) => setF({ ...f, purpose: v })} />
          <TextField id="t-age" label="Age (optional)" value={f.age} onChange={(v) => setF({ ...f, age: v.replace(/\D/g, '') })} />
          <TextField id="t-pm" label="Months left on permit (optional)" value={f.permit} onChange={(v) => setF({ ...f, permit: v.replace(/\D/g, '') })} />
          <SelectField id="t-ag" label="Agency (optional)" value={f.agencyId} options={[['', 'Any agency'], ...agencies.map((a) => [a.id, a.name] as [string, string])]} onChange={(v) => setF({ ...f, agencyId: v })} />
          <TextField id="t-td" label="Travel date (optional)" type="date" value={f.travelDate} onChange={(v) => setF({ ...f, travelDate: v })} />
          <label className="chk" style={{ alignSelf: 'end' }}><input type="checkbox" checked={f.holdsKnown} onChange={(e) => setF({ ...f, holdsKnown: e.target.checked })} />Ask “holds a visa of…”</label>
          {f.holdsKnown && <CountryPicker id="t-h" label="Valid visas or residences held (none = holds none)" countries={f.holds} withGroups={false} onChange={(c) => setF({ ...f, holds: c })} />}
        </div>
        <div className="dlg-actions"><button className="btn primary" onClick={run}>Test</button></div>
      </section>
      {r && (r.blocked ? <div className="empty" style={{ marginTop: 16 }}>{countryName(f.passport)} passports are switched off: no destination is shown.</div> : (
        <div className="table-wrap" style={{ marginTop: 16 }}><table>
          <thead><tr><th>Destination</th><th>Agency sees it</th><th>Result</th><th>Products</th><th>Decided by</th></tr></thead>
          <tbody>{r.rows.map((x) => (
            <tr key={x.destId}><td><Link href={`/visas/setup/dests/${x.destId}?tab=rules`}>{x.dest}</Link></td>
              <td>{x.shown ? <span className="badge b-green">Yes</span> : <span className="badge">No</span>}</td>
              <td>{resultBadge(x.result)}{x.depends && <div className="muted" style={{ fontSize: 13 }}>May change once asked: {x.questions.map((q) => ({ holdsVisa: 'held visas', ageUnder: 'age', ageFrom: 'age', purpose: 'purpose', permitMonths: 'permit validity', none: '' } as Record<string, string>)[q]).join(', ')}</div>}</td>
              <td>{x.offers.length ? x.offers.map((o) => <div key={o.id}>{o.name} <span className="muted">${o.price}{o.procMax ? ` · ${o.procMin}–${o.procMax} days` : ''}</span>{o.unavailable && <span className="badge b-amber" style={{ marginLeft: 6 }}>{o.unavailable}</span>}</div>) : <span className="muted">—</span>}</td>
              <td className="muted">{x.why}</td></tr>))}
          </tbody></table></div>
      ))}
    </>
  );
}

/* ---------------- library ---------------- */
function Library({ data, readOnly, reload, fail }: { data: SetupData; readOnly: boolean; reload: () => Promise<void>; fail: Fail }) {
  const toast = useToast();
  const [ed, setEd] = useState<(ReqDef & { id?: string }) | null>(null);
  const [q, setQ] = useState('');
  const list = data.library.filter((x) => !q || x.name.toLowerCase().includes(q.toLowerCase()));
  const save = async (r: ReqDef) => {
    try {
      if (ed?.id) await api(`/api/visa-setup/reqs/${ed.id}`, 'PATCH', r); else await api('/api/visa-setup/reqs', 'POST', r);
      toast('Requirement saved.'); setEd(null); await reload();
    } catch (e) { fail(e); }
  };
  return (
    <>
      <div className="cp-tools" style={{ marginBottom: 12 }}>
        <input type="search" placeholder="Search requirements" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search requirements" />
        {!readOnly && <button className="btn primary" style={{ marginLeft: 'auto' }} onClick={() => setEd({ ...EMPTY_REQ })}>New requirement</button>}
      </div>
      <div className="table-wrap"><table>
        <thead><tr><th>Requirement</th><th>Kind</th><th>Asked</th><th>Fills from</th><th className="num">Used by</th><th /></tr></thead>
        <tbody>{list.map((x) => (
          <tr key={x.id}><td><strong>{x.name}</strong>{x.help && <div className="muted" style={{ fontSize: 13 }}>{x.help}</div>}</td><td>{lbl(REQ_KINDS, x.kind)}{x.kind === 'document' && <span className="muted"> ({x.formats.join(', ')}, {x.maxMb} MB{x.maxFiles > 1 ? `, up to ${x.maxFiles}` : ''})</span>}</td>
            <td>{x.scope === 'request' ? 'Per request' : 'Per traveller'}</td><td>{x.profileField ? lbl(PROFILE_FIELDS, x.profileField) : ''}</td><td className="num">{x.used || ''}</td>
            <td className="num">{!readOnly && <><button className="btn" onClick={() => setEd(x)}>Edit</button>{' '}
              <button className="btn ghost" onClick={async () => { if (!window.confirm(`Delete “${x.name}” from the library?`)) return; try { await api(`/api/visa-setup/reqs/${x.id}`, 'DELETE'); toast('Deleted.'); await reload(); } catch (e) { fail(e); } }}>Delete</button></>}</td></tr>))}
        </tbody></table></div>
      <p className="hint">Requirements here are reused across visa products: a change applies to every product using it. A product can also have requirements of its own, and change the wording or checks for itself.</p>
      {ed && <ReqDefModal title={ed.id ? 'Edit requirement' : 'New requirement'} initial={ed} onClose={() => setEd(null)} onSave={save} />}
    </>
  );
}

/* ---------------- groups ---------------- */
function Groups({ data, readOnly, reload, fail }: { data: SetupData; readOnly: boolean; reload: () => Promise<void>; fail: Fail }) {
  const toast = useToast();
  const [ed, setEd] = useState<{ id?: string; name: string; countries: string[] } | null>(null);
  return (
    <>
      {!readOnly && <div className="cp-tools" style={{ marginBottom: 12 }}><button className="btn primary" style={{ marginLeft: 'auto' }} onClick={() => setEd({ name: '', countries: [] })}>New group</button></div>}
      <div className="table-wrap"><table>
        <thead><tr><th>Group</th><th className="num">Countries</th><th>Members</th><th /></tr></thead>
        <tbody>{data.groups.map((g) => (
          <tr key={g.id}><td><strong>{g.name}</strong></td><td className="num">{g.countries.length}</td><td className="muted" style={{ fontSize: 13 }}>{g.countries.map(countryName).join(', ')}</td>
            <td className="num">{!readOnly && <><button className="btn" onClick={() => setEd(g)}>Edit</button>{' '}
              <button className="btn ghost" onClick={async () => { if (!window.confirm(`Delete the group ${g.name}?`)) return; try { await api(`/api/visa-setup/groups/${g.id}`, 'DELETE'); toast('Group deleted.'); await reload(); } catch (e) { fail(e); } }}>Delete</button></>}</td></tr>))}
        </tbody></table></div>
      <p className="hint">Use groups in rules (“Arab League passports”, “living in the GCC”). Editing a group changes every rule that uses it.</p>
      {ed && (
        <Modal title={ed.id ? `Edit ${ed.name}` : 'New country group'} onClose={() => setEd(null)}>
          <div className="grid one">
            <TextField id="g-n" label="Name" value={ed.name} onChange={(v) => setEd({ ...ed, name: v })} />
            <CountryPicker id="g-c" label="Countries" countries={ed.countries} withGroups={false} onChange={(c) => setEd({ ...ed, countries: c })} />
          </div>
          <div className="dlg-actions"><button className="btn" onClick={() => setEd(null)}>Cancel</button>
            <button className="btn primary" onClick={async () => { try { if (ed.id) await api(`/api/visa-setup/groups/${ed.id}`, 'PATCH', { name: ed.name, countries: ed.countries }); else await api('/api/visa-setup/groups', 'POST', ed); toast('Group saved.'); setEd(null); await reload(); } catch (e) { fail(e); } }}>Save</button></div>
        </Modal>
      )}
    </>
  );
}

/* ---------------- import / export ---------------- */
function Transfer({ readOnly, reload, fail, retention }: { readOnly: boolean; reload: () => Promise<void>; fail: Fail; retention: number }) {
  const toast = useToast();
  const [days, setDays] = useState(String(retention ?? 90));
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [sum, setSum] = useState<ImportSummary | null>(null);
  const run = async () => {
    if (!file) return;
    setBusy(true);
    try {
      const fd = new FormData(); fd.append('file', file);
      const res = await fetch('/api/visa-setup/import', { method: 'POST', body: fd });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error || 'Import failed.');
      setSum(j); await reload();
    } catch (e) { fail(e); } finally { setBusy(false); }
  };
  return (
    <div className="grid">
      <section className="sheet">
        <h2>Export</h2>
        <p className="hint" style={{ marginTop: 0 }}>One Excel workbook with five sheets: Groups, Library, Destinations, Products and Rules. Use it as a backup, to review the catalogue, or as the template for an import.</p>
        <a className="btn primary" href="/api/visa-setup/export">Download the catalogue (.xlsx)</a>
      </section>
      {!readOnly && <section className="sheet">
        <h2>Import</h2>
        <p className="hint" style={{ marginTop: 0 }}>Fill the same sheets (start from an export). Groups and requirements match by name, destinations by country code, products by destination + name. The rules of each destination on the Rules sheet are replaced. Conditions and checklists aren’t in the file: existing ones are kept.</p>
        <input type="file" accept=".xlsx" onChange={(e) => { setFile(e.target.files?.[0] ?? null); setSum(null); }} />
        <div className="dlg-actions"><button className="btn primary" disabled={!file || busy} onClick={run}>{busy ? 'Importing…' : 'Import'}</button></div>
        {sum && <div style={{ marginTop: 12 }}>
          <p><b>Imported:</b> {sum.destinations} destinations, {sum.products} products, {sum.rules} rules, {sum.library} requirements, {sum.groups} groups.</p>
          {sum.problems.length > 0 && <><p className="fld-err" style={{ marginBottom: 4 }}>{sum.problems.length} row{sum.problems.length === 1 ? '' : 's'} not imported:</p><ul className="muted" style={{ fontSize: 13.5, margin: 0 }}>{sum.problems.slice(0, 50).map((p, i) => <li key={i}>{p}</li>)}</ul></>}
        </div>}
      </section>}
      <section className="sheet">
        <h2>Document retention</h2>
        <p className="hint" style={{ marginTop: 0 }}>Passport scans, bank statements and other documents of a visa request are deleted this many days after it is completed or cancelled (checked daily). The request, its outcome and the visa files themselves are kept. 0 = keep everything.</p>
        <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end' }}>
          <label className="fld"><span>Days after closing</span><input type="number" min={0} value={days} disabled={readOnly} onChange={(e) => setDays(e.target.value)} /></label>
          {!readOnly && <button className="btn primary" disabled={days === String(retention)} onClick={async () => { try { await api('/api/visa-setup/settings', 'POST', { retentionDays: Number(days) || 0 }); await reload(); toast('Saved.'); } catch (e) { fail(e); } }}>Save</button>}
        </div>
      </section>
      <section className="sheet">
        <h2>Writing passports and residences in the Rules sheet</h2>
        <ul className="muted" style={{ margin: 0, fontSize: 13.5 }}>
          <li><b>all</b> (passport) or <b>any</b> (residence): everyone</li>
          <li><b>LB, SY, GCC</b>: country codes and group names, separated by commas</li>
          <li><b>all except SY, Arab League</b>: everyone but those</li>
          <li><b>same</b> (residence): living in their passport country</li>
          <li>Result: Offered, Visa not needed, Contact us or Not offered. Products: names separated by “;”, blank = all.</li>
          <li>Requirements on the Products sheet: library names separated by “;”, with * for required (e.g. Passport copy*; Bank statement (3 months)).</li>
        </ul>
        <p className="hint">Country codes: {COUNTRIES.slice(0, 6).map(([c, n]) => `${c} ${n}`).join(', ')}… (the Destinations sheet shows the code next to each country).</p>
      </section>
    </div>
  );
}
void NumberField;
