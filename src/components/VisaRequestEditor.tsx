'use client';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { countryName } from '@/lib/countries';
import { fmtDateTime, money } from '@/lib/constants';
import {
  VISA_BADGE, VR_BADGE, VR_STATES, answerMap, answerOf, blankTraveller, evaluateForm, fieldError, travellerCtx, travellerName,
  type FormItem, type LibraryReq, type ProductReq, type VDoc, type VTraveller, type VisaRequest,
} from '@/lib/visa';
import type { VRDetail } from '@/lib/visareqroutes';
import { Thread } from './RequestParts';
import { shrink } from './DocumentsPanel';
import { useToast } from './Toast';
import { useLeaveWarning } from './useLeaveWarning';

type Mode = 'staff' | 'portal';
const PROFILE = new Set(['givenName', 'familyName', 'bornOn', 'gender', 'passportNumber', 'passportExpiry', 'nationality']);
const today = () => new Date().toISOString().slice(0, 10);

async function call<T>(url: string, method: string, body?: unknown, form?: FormData): Promise<T> {
  const r = await fetch(url, { method, headers: form ? undefined : { 'Content-Type': 'application/json' }, body: form ?? (body ? JSON.stringify(body) : undefined) });
  const d = await r.json().catch(() => ({}));
  if (r.status === 401) { window.location.reload(); throw new Error('Sign in again.'); }
  if (!r.ok) throw new Error((d as { error?: string }).error || 'Something went wrong. Try again.');
  return d as T;
}

/**
 * One visa request: trip, travellers, the requirements each traveller must meet (shown live as conditions apply),
 * uploads, what's still missing, the price, then sending it (with the agency's approval when the account requires it).
 */
export function VisaRequestEditor({ initial, base, mode, can }: { initial: VRDetail; base: string; mode: Mode; can: { edit: boolean; approve: boolean; cancel: boolean } }) {
  const toast = useToast();
  const [d, setD] = useState(initial);
  const [r, setR] = useState<VisaRequest>(initial.request);
  const [busy, setBusy] = useState('');
  const [skip, setSkip] = useState<{ mode: 'send' | 'skip'; reason: string }>({ mode: 'send', reason: '' });
  const [reject, setReject] = useState<string | null>(null);
  const saved = JSON.stringify(pickEdit(d.request));
  const dirty = JSON.stringify(pickEdit(r)) !== saved;
  useLeaveWarning(dirty);
  const draft = r.status === 'draft' && can.edit;
  const lib = useMemo(() => new Map<string, LibraryReq>(d.library.map((l) => [l.id, l])), [d.library]);
  const conditions = d.product?.conditions ?? [];
  const load = (x: VRDetail) => { setD(x); setR(x.request); };
  const fail = (e: unknown) => toast((e as Error).message, 'err');

  function formFor(t: VTraveller): FormItem[] {
    const reqs: ProductReq[] = d.reqsFor[t.id] ?? d.baseReqs;
    const ctx = travellerCtx(r, t, today());
    const first = evaluateForm(reqs, conditions, lib, ctx, {});
    return evaluateForm(reqs, conditions, lib, ctx, answerMap(first.items, t, r)).items.filter((i) => i.visible);
  }
  const reqItems = (() => {
    const m = new Map<string, FormItem>();
    for (const t of r.travellers.length ? r.travellers : [blankTraveller()]) for (const it of formFor(t)) if (it.def.scope === 'request') { const p = m.get(it.key); m.set(it.key, p ? { ...p, required: p.required || it.required } : it); }
    return [...m.values()];
  })();

  async function save(quiet = false) {
    setBusy('save');
    try { const x = await call<VRDetail>(`${base}/requests/${r.id}`, 'PATCH', pickEdit(r)); load(x); if (!quiet) toast('Saved.'); return x; }
    catch (e) { fail(e); return null; } finally { setBusy(''); }
  }
  async function upload(it: FormItem, travellerId: string, file: File) {
    if (dirty && !(await save(true))) return;
    const f = it.def.formats.includes('jpg') ? await shrink(file) : file;
    const form = new FormData(); form.append('file', f, f.name); form.append('reqKey', it.key); form.append('travellerId', travellerId);
    setBusy('up');
    try { load(await call<VRDetail>(`${base}/requests/${r.id}/files`, 'POST', undefined, form)); toast('Uploaded.'); } catch (e) { fail(e); } finally { setBusy(''); }
  }
  async function removeFile(doc: VDoc) {
    if (!window.confirm(`Remove ${doc.name}?`)) return;
    try { load(await call<VRDetail>(`${base}/files/${r.id}/${doc.id}`, 'DELETE')); } catch (e) { fail(e); }
  }
  async function act(path: string, body: unknown = {}, ok = '') {
    if (dirty && path === 'submit' && !(await save(true))) return;
    setBusy(path);
    try { load(await call<VRDetail>(`${base}/requests/${r.id}/${path}`, 'POST', body)); if (ok) toast(ok); } catch (e) { fail(e); } finally { setBusy(''); }
  }
  const setT = (i: number, x: Partial<VTraveller>) => setR({ ...r, travellers: r.travellers.map((t, j) => (j === i ? { ...t, ...x } : t)) });
  const needsApproval = d.approval.on && d.price.total > d.approval.above;
  const label = VR_STATES.find(([k]) => k === r.status)?.[1] ?? r.status;
  const fileUrl = (doc: VDoc, dl = false) => `${base}/files/${r.id}/${doc.id}${dl ? '?dl=1' : ''}`;

  const field = (it: FormItem, t: VTraveller | null, i: number) => {
    const v = answerOf(it, t, r);
    const put = (x: string) => (t ? setT(i, { answers: { ...t.answers, [it.key]: x } }) : setR({ ...r, answers: { ...r.answers, [it.key]: x } }));
    const err = v ? fieldError(it.def, v, it.required) : '';
    const id = `f-${t?.id ?? 'rq'}-${it.key}`;
    if (it.def.kind === 'document') {
      const docs = r.docs.filter((x) => x.reqKey === it.key && x.travellerId === (t?.id ?? ''));
      const savedT = !t || d.request.travellers.some((x) => x.id === t.id);
      return (
        <div key={it.key} className="fld wide">
          <span>{it.label}{it.required && <span className="req-star"> *</span>}</span>
          {docs.map((x) => <div key={x.id} style={{ display: 'flex', gap: 8, alignItems: 'center' }}>📎 <a href={fileUrl(x)} target="_blank" rel="noreferrer">{x.name}</a> <span className="muted" style={{ fontSize: 12.5 }}>{Math.round(x.size / 1024)} KB</span>
            {draft && <button className="btn ghost" style={{ padding: '1px 8px' }} onClick={() => removeFile(x)}>Remove</button>}</div>)}
          {draft && docs.length < (it.def.maxFiles || 1) && (savedT
            ? <input id={id} type="file" accept={it.def.formats.map((x) => (x === 'pdf' ? '.pdf,application/pdf' : x === 'jpg' ? '.jpg,.jpeg,image/jpeg' : '.png,image/png')).join(',')} disabled={!!busy} onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; if (file) upload(it, t?.id ?? '', file); }} />
            : <span className="muted" style={{ fontSize: 13 }}>Save the traveller first, then upload.</span>)}
          <span className="muted" style={{ fontSize: 12.5 }}>{it.def.formats.join(', ').toUpperCase()}, up to {Math.min(it.def.maxMb || 4, 4)} MB{(it.def.maxFiles || 1) > 1 ? `, up to ${it.def.maxFiles} files` : ''}{it.help ? ` · ${it.help}` : ''}{it.def.sample ? <> · <a href={it.def.sample} target="_blank" rel="noreferrer">sample</a></> : null}</span>
        </div>
      );
    }
    return (
      <label key={it.key} className="fld" htmlFor={id}>
        <span>{it.label}{it.required && <span className="req-star"> *</span>}</span>
        {it.def.kind === 'choice' ? <select id={id} value={v} disabled={!draft} onChange={(e) => put(e.target.value)}><option value="">Choose…</option>{it.def.options.map((o) => <option key={o}>{o}</option>)}</select>
          : it.def.kind === 'yesno' ? <select id={id} value={v} disabled={!draft} onChange={(e) => put(e.target.value)}><option value="">Choose…</option><option value="yes">Yes</option><option value="no">No</option></select>
            : <input id={id} type={it.def.kind === 'date' ? 'date' : it.def.kind === 'number' ? 'number' : 'text'} value={v} disabled={!draft} onChange={(e) => put(e.target.value)} />}
        {it.help && <span className="muted" style={{ fontSize: 12.5 }}>{it.help}</span>}
        {err && <span className="fld-err">{err}</span>}
      </label>
    );
  };

  return (
    <>
      <div className="cp">
        <div className="crumbs"><Link className="crumb" href={mode === 'staff' ? '/visas' : '/portal/visas'}>Visa requests</Link><span className="sep">/</span><span>{r.ref}</span></div>
        <div className="cp-actions">
          <span className={`badge ${VR_BADGE[r.status]}`}>{label}</span>
          {draft && <button className="btn" disabled={!dirty || !!busy} onClick={() => save()}>{busy === 'save' ? 'Saving…' : 'Save draft'}</button>}
          {can.cancel && (r.status === 'draft' || r.status === 'approval' || (mode === 'staff' && r.status === 'submitted')) && <button className="btn ghost" onClick={() => window.confirm('Cancel this visa request?') && act('cancel', {}, 'Cancelled.')}>Cancel request</button>}
        </div>
      </div>
      <div className="recpage">
        <div className="recmain">
          <section className="sheet">
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'baseline' }}>
              <h2 style={{ margin: 0 }}>{r.productName}</h2><span className="badge">{VISA_BADGE[r.productType] ?? r.productType}</span><span className="muted">{r.destName}</span>
            </div>
            <p className="muted" style={{ margin: '6px 0 0' }}>{countryName(r.passport)} passport · living in {countryName(r.residence)}{mode === 'staff' && <> · <b>{r.contactName}</b> ({r.contactType === 'customer' ? 'individual' : r.contactType}){r.leadId && <> · <Link className="link" href={`/crm/${r.leadId}`}>opportunity {r.leadRef}</Link></>}</>} · {r.source === 'staff' ? `prepared at our office by ${r.createdBy}` : `by ${r.createdBy}`} · {fmtDateTime(r.createdAt)}</p>
            {r.rejected && r.status === 'draft' && <div className="vwarn">Returned by {r.rejected.by}: {r.rejected.reason}</div>}
            {r.status === 'approval' && <div className="vwarn">Waiting for approval by the agency{mode === 'portal' && !can.approve ? ' (an approver on your account)' : ''}.</div>}
            {r.approval?.skipped && <div className="vwarn">Agency approval skipped by {r.approval.by}: {r.approval.reason}</div>}
            {d.product?.instructions && <p className="pre" style={{ marginBottom: 0 }}>{d.product.instructions}</p>}
            <div className="grid" style={{ marginTop: 12 }}>
              <label className="fld"><span>Travel date</span><input type="date" value={r.travelDate} disabled={!draft} onChange={(e) => setR({ ...r, travelDate: e.target.value })} /></label>
              <label className="fld"><span>Return date</span><input type="date" value={r.returnDate} disabled={!draft} onChange={(e) => setR({ ...r, returnDate: e.target.value })} /></label>
              {d.product?.expressOn && <label className="chk" style={{ alignSelf: 'end' }}><input type="checkbox" checked={r.express} disabled={!draft} onChange={(e) => setR({ ...r, express: e.target.checked })} />Express ({d.product.expressHours} h, +{money(d.product.expressFee)} per traveller)</label>}
            </div>
          </section>

          {r.travellers.map((t, i) => {
            const items = formFor(t).filter((it) => it.def.scope !== 'request' && !(it.def.profileField && PROFILE.has(it.def.profileField)));
            const sections = [...new Set(items.map((x) => x.section))];
            return (
              <section key={t.id} className="sheet" style={{ marginTop: 16 }}>
                <div style={{ display: 'flex', alignItems: 'center' }}><h2 style={{ margin: 0 }}>Traveller {i + 1}: {travellerName(t)}</h2>
                  {draft && <button className="btn ghost" style={{ marginLeft: 'auto' }} onClick={() => window.confirm(`Remove ${travellerName(t)} and their files?`) && setR({ ...r, travellers: r.travellers.filter((x) => x.id !== t.id) })}>Remove</button>}</div>
                <div className="grid" style={{ marginTop: 10 }}>
                  <label className="fld"><span>Given name(s) <span className="req-star">*</span></span><input value={t.givenName} disabled={!draft} onChange={(e) => setT(i, { givenName: e.target.value })} /></label>
                  <label className="fld"><span>Family name <span className="req-star">*</span></span><input value={t.familyName} disabled={!draft} onChange={(e) => setT(i, { familyName: e.target.value })} /></label>
                  <label className="fld"><span>Date of birth <span className="req-star">*</span></span><input type="date" value={t.bornOn} disabled={!draft} onChange={(e) => setT(i, { bornOn: e.target.value })} /></label>
                  <label className="fld"><span>Gender</span><select value={t.gender} disabled={!draft} onChange={(e) => setT(i, { gender: e.target.value })}><option value="">Choose…</option><option value="m">Male</option><option value="f">Female</option></select></label>
                  <label className="fld"><span>Passport number <span className="req-star">*</span></span><input value={t.passportNumber} disabled={!draft} onChange={(e) => setT(i, { passportNumber: e.target.value.toUpperCase() })} /></label>
                  <label className="fld"><span>Passport expiry <span className="req-star">*</span></span><input type="date" value={t.passportExpiry} disabled={!draft} onChange={(e) => setT(i, { passportExpiry: e.target.value })} /></label>
                </div>
                {sections.map((s) => <div key={s}><h3 className="vsec">{s}</h3><div className="grid">{items.filter((x) => x.section === s).map((it) => field(it, t, i))}</div></div>)}
              </section>
            );
          })}
          {draft && <div style={{ marginTop: 12 }}><button className="btn" onClick={() => setR({ ...r, travellers: [...r.travellers, blankTraveller()] })}>Add traveller</button></div>}
          {!r.travellers.length && !draft && <div className="empty" style={{ marginTop: 16 }}>No travellers.</div>}

          {reqItems.length > 0 && <section className="sheet" style={{ marginTop: 16 }}>
            <h2>For the whole request</h2>
            <div className="grid">{reqItems.map((it) => field(it, null, -1))}</div>
          </section>}

          <div style={{ marginTop: 16 }}><Thread messages={r.messages} mine={mode === 'staff' ? 'staff' : 'customer'} canWrite={r.status !== 'cancelled'} placeholder={mode === 'staff' ? 'Message to the agency' : 'Message to our visa team'}
            onSend={async (text) => { try { load(await call<VRDetail>(`${base}/requests/${r.id}/message`, 'POST', { text })); } catch (e) { fail(e); } }} /></div>
        </div>

        <aside className="chatter" style={{ alignSelf: 'start' }}>
          <h3>Price</h3>
          {d.price.lines.length ? <table className="mini"><tbody>
            {d.price.lines.map((l) => <tr key={l.travellerId}><td>{l.name}{l.child ? ' (child)' : ''}</td><td className="num">{money(l.total)}</td></tr>)}
            <tr><th>Total</th><th className="num">{money(d.price.total)}</th></tr>
          </tbody></table> : <p className="muted" style={{ marginTop: 0 }}>{money(d.product?.price ?? 0)} per traveller. Add travellers to see the total.</p>}
          {dirty && <p className="muted" style={{ fontSize: 13 }}>Save to update the total and the checks.</p>}
          {r.status === 'draft' && <>
            <h3 style={{ marginTop: 16 }}>Before sending</h3>
            {d.problems.length ? <ul className="vproblems">{d.problems.map((p) => <li key={p}>{p}</li>)}</ul> : <p className="b-green badge">Ready to send</p>}
            {draft && mode === 'staff' && needsApproval && <div className="vcard" style={{ marginTop: 8 }}>
              <b>{r.contactName} requires its manager’s approval{d.approval.above ? ` above ${money(d.approval.above)}` : ''}.</b>
              <label className="chk"><input type="radio" name="ap" checked={skip.mode === 'send'} onChange={() => setSkip({ ...skip, mode: 'send' })} />Send for the agency’s approval</label>
              <label className="chk"><input type="radio" name="ap" checked={skip.mode === 'skip'} onChange={() => setSkip({ ...skip, mode: 'skip' })} />Skip approval</label>
              {skip.mode === 'skip' && <input placeholder="Why? e.g. Approved by phone by the manager" value={skip.reason} onChange={(e) => setSkip({ ...skip, reason: e.target.value })} />}
            </div>}
            {draft && <button className="btn primary" style={{ width: '100%', marginTop: 8 }} disabled={!!busy || (!dirty && d.problems.length > 0)}
              onClick={() => act('submit', mode === 'staff' ? { approval: needsApproval ? skip.mode : undefined, reason: skip.reason } : {}, '')}>
              {busy === 'submit' ? 'Sending…' : mode === 'portal' ? (needsApproval && !can.approve ? 'Send for approval' : 'Send to our visa team') : needsApproval && skip.mode === 'send' ? 'Send for the agency’s approval' : 'Submit the request'}</button>}
          </>}
          {r.status === 'approval' && mode === 'portal' && can.approve && <>
            <h3 style={{ marginTop: 16 }}>Your approval</h3>
            <button className="btn primary" style={{ width: '100%' }} disabled={!!busy} onClick={() => act('approve', {}, 'Approved and sent.')}>Approve and send</button>
            {reject === null ? <button className="btn" style={{ width: '100%', marginTop: 6 }} onClick={() => setReject('')}>Return with a note</button> : <>
              <textarea rows={2} style={{ width: '100%', marginTop: 6 }} placeholder="What should be fixed?" value={reject} onChange={(e) => setReject(e.target.value)} />
              <button className="btn" style={{ width: '100%', marginTop: 6 }} disabled={!!busy} onClick={() => act('reject', { reason: reject }, 'Returned.')}>Return to draft</button></>}
          </>}
          {r.status === 'submitted' && <p className="muted" style={{ fontSize: 13.5 }}>Sent {fmtDateTime(r.submittedAt)}{r.approval && !r.approval.skipped ? `, approved by ${r.approval.by}` : ''}. {mode === 'portal' ? 'Our visa team will review it and message you here.' : ''}</p>}
        </aside>
      </div>
    </>
  );
}
const pickEdit = (r: VisaRequest) => ({ travellers: r.travellers, answers: r.answers, express: r.express, travelDate: r.travelDate, returnDate: r.returnDate });
