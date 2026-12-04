'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api } from '@/lib/client';
import { countryName } from '@/lib/countries';
import {
  EMPTY_RULE_OVER, PURPOSES, REGIONS, RESULTS, RULE_CONDS, VISA_BADGE, describeCond, describePassport, describeResidence,
  type Destination, type Group, type LibraryReq, type Rule, type VisaProduct,
} from '@/lib/visa';
import { CountryPicker, CountrySelect } from './CountryPicker';
import { NumberField, SelectField, TextArea, TextField } from './Fields';
import { Modal } from './Modal';
import { resultBadge } from './VisaParts';
import { useToast } from './Toast';

type Data = { dest: Destination; products: VisaProduct[]; rules: Rule[] };
type RuleDraft = Omit<Rule, 'id'> & { id?: string };
const TABS = [['products', 'Visa products'], ['rules', 'Who can apply (rules)'], ['details', 'Details']] as const;
const rank = (r: Rule) => ({ list: 3, allExcept: 2, all: 1 })[r.passport.mode] * 100 + ({ list: 3, same: 3, allExcept: 2, any: 1 })[r.residence.mode] * 10 + (r.cond.kind === 'none' ? 0 : 5);
const newRule = (destId: string): RuleDraft => ({
  destId, passport: { mode: 'list', countries: [], groups: [] }, residence: { mode: 'any', countries: [], groups: [] },
  cond: { kind: 'none', values: [], num: 0 }, productIds: [], result: 'offered', over: { ...EMPTY_RULE_OVER }, note: '',
});

export function VisaDestination({ initial, groups, library, tab: tab0, readOnly, others }: { initial: Data; groups: Group[]; library: LibraryReq[]; tab: string; readOnly: boolean; others: { id: string; name: string }[] }) {
  const router = useRouter();
  const toast = useToast();
  const [data, setData] = useState(initial);
  const [tab, setTab] = useState(TABS.some(([k]) => k === tab0) ? tab0 : 'products');
  const [f, setF] = useState({ region: initial.dest.region, active: initial.dest.active, notes: initial.dest.notes, noRule: initial.dest.noRule });
  const [rule, setRule] = useState<RuleDraft | null>(null);
  const [spread, setSpread] = useState<Rule | null>(null);
  const [copyFrom, setCopyFrom] = useState<string | null>(null);
  const [dup, setDup] = useState<string | null>(null);
  const d = data.dest;
  const reload = async () => setData(await api<Data>(`/api/visa-setup/dests/${d.id}`));
  const fail = (e: unknown) => toast((e as Error).message, 'err');
  const go = (t: string) => { setTab(t); window.history.replaceState(null, '', `/visas/setup/dests/${d.id}?tab=${t}`); };
  const dirty = f.region !== d.region || f.active !== d.active || f.notes !== d.notes || f.noRule !== d.noRule;
  const pname = (id: string) => data.products.find((p) => p.id === id)?.name ?? 'deleted product';
  const rules = [...data.rules].sort((a, b) => rank(b) - rank(a));
  return (
    <>
      <div className="cp">
        <div className="crumbs"><Link className="crumb" href="/visas/setup">Visa setup</Link><span className="sep">/</span><span>{d.name}</span></div>
        <div className="cp-actions">
          {!d.active && <span className="badge">Off</span>}
          {!readOnly && tab === 'products' && <Link className="btn primary" href={`/visas/setup/products/new?dest=${d.id}`}>New visa product</Link>}
          {!readOnly && tab === 'rules' && <><button className="btn" onClick={() => setCopyFrom('')}>Copy rules from…</button><button className="btn primary" onClick={() => setRule(newRule(d.id))}>Add rule</button></>}
        </div>
        <div className="cp-tools"><div className="tabs" role="tablist">{TABS.map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} className={`tab ${tab === k ? 'on' : ''}`} onClick={() => go(k)}>{l}{k === 'rules' ? ` (${data.rules.length})` : k === 'products' ? ` (${data.products.length})` : ''}</button>)}</div></div>
      </div>

      {tab === 'products' && (data.products.length === 0 ? <div className="empty">No visa products yet. Add one for each visa you process for {d.name}, e.g. “30-day tourist eVisa”.</div> : (
        <div className="table-wrap"><table>
          <thead><tr><th>Visa product</th><th>Type</th><th>Entries · stay</th><th>Processing</th><th className="num">Price</th><th className="num">Requirements</th><th className="num">Conditions</th><th>Status</th>{!readOnly && <th />}</tr></thead>
          <tbody>{data.products.map((p) => (
            <tr key={p.id}><td><Link href={`/visas/setup/products/${p.id}`}><strong>{p.name}</strong></Link></td><td>{VISA_BADGE[p.type]}</td>
              <td>{p.entries}{p.stayDays ? ` · ${p.stayDays} days` : ''}</td><td>{p.procMax ? `${p.procMin}–${p.procMax} working days` : ''}{p.expressOn && <span className="muted"> · express {p.expressHours} h</span>}</td>
              <td className="num">${p.price}</td><td className="num">{p.reqs.length} <span className="muted">({p.reqs.filter((r) => r.required).length} required)</span></td><td className="num">{p.conditions.length || ''}</td>
              <td>{p.active ? <span className="badge b-green">On</span> : <span className="badge">Off</span>}</td>
              {!readOnly && <td className="num"><button className="btn" title="Copy this product, switched off until you check it" onClick={async () => { try { const r = await api<{ id: string }>(`/api/visa-setup/products/${p.id}/duplicate`, 'POST', {}); toast('Copied. The copy is switched off until you check it.'); router.push(`/visas/setup/products/${r.id}`); } catch (e) { fail(e); } }}>Clone</button></td>}</tr>))}
          </tbody></table></div>
      ))}

      {tab === 'rules' && <>
        {rules.length === 0 ? <div className="empty">No rules yet, so no agency sees {d.name}. Add a rule saying which passports (and residences) can request which products.</div> : (
          <div className="table-wrap"><table>
            <thead><tr><th>Passport</th><th>Residence</th><th>Extra condition</th><th>Result</th><th>Products</th><th>Changes</th><th /></tr></thead>
            <tbody>{rules.map((r) => (
              <tr key={r.id}><td>{describePassport(r.passport, groups)}</td><td>{describeResidence(r.residence, groups)}</td><td>{describeCond(r.cond, groups) || <span className="muted">—</span>}</td>
                <td>{resultBadge(r.result)}</td><td>{r.result !== 'offered' ? '' : r.productIds.length ? r.productIds.map(pname).join(', ') : <span className="muted">All active products</span>}</td>
                <td className="muted" style={{ fontSize: 13 }}>{[r.over.price != null ? `price $${r.over.price}` : '', r.over.procMax != null ? `processing ${r.over.procMin ?? 0}–${r.over.procMax} days` : '', r.over.addReqs.length ? `+${r.over.addReqs.length} requirement(s)` : '', r.over.removeReqs.length ? `−${r.over.removeReqs.length} requirement(s)` : '', r.note].filter(Boolean).join(' · ')}</td>
                <td className="num" style={{ whiteSpace: 'nowrap' }}>{!readOnly && <><button className="btn" onClick={() => setRule(r)}>Edit</button>{' '}<button className="btn" title="Add the same rule to other destinations" onClick={() => setSpread(r)}>Apply to…</button>{' '}
                  <button className="btn ghost" onClick={async () => { if (!window.confirm('Delete this rule?')) return; try { await api(`/api/visa-setup/rules/${r.id}`, 'DELETE'); await reload(); toast('Rule deleted.'); } catch (e) { fail(e); } }}>Delete</button></>}</td></tr>))}
            </tbody></table></div>
        )}
        <p className="hint">Rules are listed from the most specific to the broadest. For each traveller, the most specific matching rule decides. A “Not offered” rule can carve one case out of a broader one. Check the result in the Rule tester.</p>
      </>}

      {tab === 'details' && (
        <section className="sheet">
          <div className="grid">
            <TextField id="d-c" label="Country" value={`${d.name} (${d.country})`} onChange={() => undefined} disabled />
            <SelectField id="d-r" label="Region" value={f.region} disabled={readOnly} options={[['', 'Choose…'], ...REGIONS.map((r) => [r, r] as [string, string])]} onChange={(v) => setF({ ...f, region: v })} />
            <SelectField id="d-nr" label="Passports with no rule here" value={f.noRule} disabled={readOnly} options={[['hide', 'Don’t show this destination'], ['contact', 'Show it with “Contact us”']]} onChange={(v) => setF({ ...f, noRule: v as 'hide' | 'contact' })} />
            <label className="tgl" style={{ alignSelf: 'end' }}><input type="checkbox" checked={f.active} disabled={readOnly} onChange={(e) => setF({ ...f, active: e.target.checked })} /> <span><b>On</b>: shown in the portal (when rules allow)</span></label>
            <TextArea id="d-n" label="Notes shown to agencies (embassy address, holidays, current delays)" rows={5} disabled={readOnly} value={f.notes} onChange={(v) => setF({ ...f, notes: v })} />
          </div>
          {!readOnly && <div className="dlg-actions">
            <button className="btn ghost" onClick={async () => { if (!window.confirm(`Delete ${d.name}?`)) return; try { await api(`/api/visa-setup/dests/${d.id}`, 'DELETE'); router.push('/visas/setup'); router.refresh(); } catch (e) { fail(e); } }}>Delete</button>
            <button className="btn" onClick={() => setDup('')}>Duplicate to another country</button>
            <button className="btn primary" disabled={!dirty} onClick={async () => { try { await api(`/api/visa-setup/dests/${d.id}`, 'PATCH', f); await reload(); toast('Saved.'); } catch (e) { fail(e); } }}>Save</button>
          </div>}
        </section>
      )}

      {rule && <RuleEditor draft={rule} products={data.products} groups={groups} library={library} onClose={() => setRule(null)}
        onSave={async (r) => { try { if (r.id) await api(`/api/visa-setup/rules/${r.id}`, 'PATCH', r); else await api('/api/visa-setup/rules', 'POST', r); setRule(null); await reload(); toast('Rule saved.'); } catch (e) { fail(e); } }} />}
      {spread && <SpreadRule rule={spread} others={others} onClose={() => setSpread(null)} onDone={(n, skipped) => { setSpread(null); toast(`Added to ${n} destination${n === 1 ? '' : 's'}.${skipped.length ? ` Skipped (no product with the same name): ${skipped.join(', ')}.` : ''}`); }} fail={fail} />}
      {copyFrom !== null && (
        <Modal title={`Copy rules into ${d.name}`} onClose={() => setCopyFrom(null)}>
          <SelectField id="cf" label="Copy every rule of" value={copyFrom} options={[['', 'Choose…'], ...others.map((o) => [o.id, o.name] as [string, string])]} onChange={setCopyFrom} />
          <p className="hint">Products are matched by name. A rule naming products that don’t exist here is skipped. Existing rules here are kept.</p>
          <div className="dlg-actions"><button className="btn" onClick={() => setCopyFrom(null)}>Cancel</button>
            <button className="btn primary" disabled={!copyFrom} onClick={async () => { try { const r = await api<{ copied: number; skipped: number }>('/api/visa-setup/rules/copy', 'POST', { from: copyFrom, to: d.id }); setCopyFrom(null); await reload(); toast(`${r.copied} rule${r.copied === 1 ? '' : 's'} copied${r.skipped ? `, ${r.skipped} skipped` : ''}.`); } catch (e) { fail(e); } }}>Copy</button></div>
        </Modal>
      )}
      {dup !== null && (
        <Modal title={`Duplicate ${d.name}`} onClose={() => setDup(null)}>
          <CountrySelect id="dup" label="New destination country" value={dup} onChange={setDup} />
          <p className="hint">Creates the new destination with copies of all visa products (requirements, conditions, checklists) and rules. Adjust what differs afterwards.</p>
          <div className="dlg-actions"><button className="btn" onClick={() => setDup(null)}>Cancel</button>
            <button className="btn primary" disabled={!dup} onClick={async () => { try { const r = await api<{ id: string }>(`/api/visa-setup/dests/${d.id}/duplicate`, 'POST', { country: dup }); router.push(`/visas/setup/dests/${r.id}`); } catch (e) { fail(e); } }}>Duplicate</button></div>
        </Modal>
      )}
    </>
  );
}

function RuleEditor({ draft, products, groups, library, onClose, onSave }: { draft: RuleDraft; products: VisaProduct[]; groups: Group[]; library: LibraryReq[]; onClose: () => void; onSave: (r: RuleDraft) => Promise<void> }) {
  const [r, setR] = useState<RuleDraft>(JSON.parse(JSON.stringify(draft)));
  const [busy, setBusy] = useState(false);
  const up = (x: Partial<RuleDraft>) => setR({ ...r, ...x });
  const over = (x: Partial<Rule['over']>) => setR({ ...r, over: { ...r.over, ...x } });
  const nOrNull = (v: string) => (v.trim() === '' ? null : Number(v));
  // Requirements that can be dropped for this case: those on the destination's products.
  const libName = new Map(library.map((l) => [l.id, l.name]));
  const removable = [...new Map(products.flatMap((p) => p.reqs.map((q) => (q.reqId ? [q.reqId, libName.get(q.reqId) ?? ''] : [q.key, q.own?.name ?? ''])))).entries()].filter(([, n]) => n) as [string, string][];
  const holdValues = r.cond.values.filter((v) => !v.startsWith('g:')), holdGroups = r.cond.values.filter((v) => v.startsWith('g:')).map((v) => v.slice(2));
  return (
    <Modal title={r.id ? 'Edit rule' : 'New rule'} onClose={onClose}>
      <div className="grid one">
        <SelectField id="ru-pm" label="Passports" value={r.passport.mode} options={[['list', 'These passports'], ['allExcept', 'All passports except'], ['all', 'All passports']]} onChange={(v) => up({ passport: { ...r.passport, mode: v as Rule['passport']['mode'] } })} />
        {r.passport.mode !== 'all' && <CountryPicker id="ru-p" label={r.passport.mode === 'allExcept' ? 'Except' : 'Passports'} countries={r.passport.countries} groups={r.passport.groups} allGroups={groups} onChange={(c, g) => up({ passport: { ...r.passport, countries: c, groups: g } })} />}
        <SelectField id="ru-rm" label="Country of residence" value={r.residence.mode} options={[['any', 'Any residence'], ['same', 'Living in their passport country'], ['list', 'Living in'], ['allExcept', 'Living anywhere except']]} onChange={(v) => up({ residence: { ...r.residence, mode: v as Rule['residence']['mode'] } })} />
        {(r.residence.mode === 'list' || r.residence.mode === 'allExcept') && <CountryPicker id="ru-r" label="Countries of residence" countries={r.residence.countries} groups={r.residence.groups} allGroups={groups} onChange={(c, g) => up({ residence: { ...r.residence, countries: c, groups: g } })} />}
        <SelectField id="ru-ck" label="Extra condition (optional)" value={r.cond.kind} options={RULE_CONDS} onChange={(v) => up({ cond: { kind: v as Rule['cond']['kind'], values: [], num: 0 } })} />
        {r.cond.kind === 'holdsVisa' && <CountryPicker id="ru-hv" label="Valid visa or residence of (any one)" countries={holdValues} groups={holdGroups} allGroups={groups} onChange={(c, g) => up({ cond: { ...r.cond, values: [...c, ...g.map((x) => `g:${x}`)] } })} />}
        {r.cond.kind === 'purpose' && <div className="fld"><span>Purposes</span><div className="chips">{PURPOSES.map(([k, l]) => <label key={k} className="chk"><input type="checkbox" checked={r.cond.values.includes(k)} onChange={(e) => up({ cond: { ...r.cond, values: e.target.checked ? [...r.cond.values, k] : r.cond.values.filter((x) => x !== k) } })} />{l}</label>)}</div></div>}
        {['ageUnder', 'ageFrom', 'permitMonths'].includes(r.cond.kind) && <NumberField id="ru-cn" label={r.cond.kind === 'permitMonths' ? 'Months' : 'Age'} value={r.cond.num} onChange={(v) => up({ cond: { ...r.cond, num: v } })} />}
        <SelectField id="ru-res" label="Result" value={r.result} options={RESULTS} onChange={(v) => up({ result: v as Rule['result'] })} />
        {r.result === 'offered' && <>
          <div className="fld"><span>Products offered (none ticked = all active products)</span>
            {products.length === 0 ? <span className="muted">No visa products yet.</span> : products.map((p) => (
              <label key={p.id} className="chk"><input type="checkbox" checked={r.productIds.includes(p.id)} onChange={(e) => up({ productIds: e.target.checked ? [...r.productIds, p.id] : r.productIds.filter((x) => x !== p.id) })} />{p.name}{!p.active && <span className="muted"> (off)</span>}</label>))}
          </div>
          <details><summary>Changes for this case (optional): price, processing, requirements</summary>
            <div className="grid" style={{ marginTop: 10 }}>
              <TextField id="ru-op" label="Price (USD, blank = product price)" value={r.over.price == null ? '' : String(r.over.price)} onChange={(v) => over({ price: nOrNull(v) })} />
              <TextField id="ru-oc" label="Child price (blank = product’s)" value={r.over.childPrice == null ? '' : String(r.over.childPrice)} onChange={(v) => over({ childPrice: nOrNull(v) })} />
              <TextField id="ru-o1" label="Processing from (days)" value={r.over.procMin == null ? '' : String(r.over.procMin)} onChange={(v) => over({ procMin: nOrNull(v) })} />
              <TextField id="ru-o2" label="Processing to (days)" value={r.over.procMax == null ? '' : String(r.over.procMax)} onChange={(v) => over({ procMax: nOrNull(v) })} />
              <div className="fld wide"><span>Extra requirements for this case</span>
                <select value="" onChange={(e) => e.target.value && over({ addReqs: [...r.over.addReqs, e.target.value] })}><option value="">Add from the library…</option>{library.filter((l) => !r.over.addReqs.includes(l.id)).map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select>
                <div className="chips" style={{ marginTop: 6 }}>{r.over.addReqs.map((id) => <span key={id} className="cpick-tag">{libName.get(id) ?? 'deleted'}<button type="button" onClick={() => over({ addReqs: r.over.addReqs.filter((x) => x !== id) })}>×</button></span>)}</div>
              </div>
              <div className="fld wide"><span>Requirements not needed for this case</span>
                <div className="chips">{removable.length ? removable.map(([k, n]) => <label key={k} className="chk"><input type="checkbox" checked={r.over.removeReqs.includes(k)} onChange={(e) => over({ removeReqs: e.target.checked ? [...r.over.removeReqs, k] : r.over.removeReqs.filter((x) => x !== k) })} />{n}</label>) : <span className="muted">The products have no requirements yet.</span>}</div>
              </div>
            </div>
          </details>
        </>}
        <TextField id="ru-note" label="Note (internal)" value={r.note} onChange={(v) => up({ note: v })} />
      </div>
      <div className="dlg-actions"><button className="btn" onClick={onClose}>Cancel</button>
        <button className="btn primary" disabled={busy} onClick={async () => { setBusy(true); try { await onSave(r); } finally { setBusy(false); } }}>{busy ? 'Saving…' : 'Save rule'}</button></div>
    </Modal>
  );
}

function SpreadRule({ rule, others, onClose, onDone, fail }: { rule: Rule; others: { id: string; name: string }[]; onClose: () => void; onDone: (n: number, skipped: string[]) => void; fail: (e: unknown) => void }) {
  const [pick, setPick] = useState<string[]>([]);
  const [q, setQ] = useState('');
  return (
    <Modal title="Add this rule to other destinations" onClose={onClose}>
      <input type="search" placeholder="Filter" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Filter destinations" style={{ marginBottom: 8 }} />
      <div style={{ maxHeight: 280, overflow: 'auto' }}>{others.filter((o) => !q || o.name.toLowerCase().includes(q.toLowerCase())).map((o) => (
        <label key={o.id} className="chk" style={{ display: 'flex' }}><input type="checkbox" checked={pick.includes(o.id)} onChange={(e) => setPick(e.target.checked ? [...pick, o.id] : pick.filter((x) => x !== o.id))} />{o.name}</label>))}</div>
      <p className="hint">{rule.productIds.length ? 'Products are matched by name; a destination without a product of the same name is skipped.' : 'The rule offers all active products of each destination.'}</p>
      <div className="dlg-actions"><button className="btn" onClick={onClose}>Cancel</button>
        <button className="btn primary" disabled={!pick.length} onClick={async () => { try { const { id: _i, destId, ...body } = rule; void _i; const r = await api<{ added: number; skipped: string[] }>('/api/visa-setup/rules/many', 'POST', { rule: body, destIds: pick, fromDestId: destId }); onDone(r.added, r.skipped); } catch (e) { fail(e); } }}>Add to {pick.length || ''} destination{pick.length === 1 ? '' : 's'}</button></div>
    </Modal>
  );
}
void countryName;
