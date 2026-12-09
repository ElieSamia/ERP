'use client';
import Link from 'next/link';
import { useState } from 'react';
import { fmtDate, fmtDateTime, money } from '@/lib/constants';
import { VISA_FILE, isOnline, travellerName, type VisaRequest } from '@/lib/visa';
import { FilePreview } from './FilePreview';

type Act = (path: string, body?: unknown, ok?: string) => Promise<void>;
const today = () => new Date().toISOString().slice(0, 10);

/** Our side of a visa request: accept, assignment, embassy step, outcomes and visa files, checklist and internal notes. */
export function VisaDeskPanel({ r, users, act, upload, busy, canEdit, fileUrl, removeFile, fixCount, product }: {
  product: { applyName?: string; applyUrl?: string } | null;
  r: VisaRequest; users: { id: string; name: string }[]; act: Act; upload: (travellerId: string, file: File) => Promise<void>; busy: string; canEdit: boolean;
  fileUrl: (d: { id: string }) => string; removeFile: (d: VisaRequest['docs'][number]) => void; fixCount: number;
}) {
  const [acc, setAcc] = useState({ assignedId: '', invoice: true });
  const [ask, setAsk] = useState('');
  const online = isOnline(r.productType);
  const [emb, setEmb] = useState({ ...r.embassy, where: r.embassy.where || product?.applyName || '' });
  const [oc, setOc] = useState<Record<string, { result: string; visaNo: string; validFrom: string; validTo: string; reason: string }>>(
    Object.fromEntries(r.travellers.map((t) => [t.id, { result: r.outcomes[t.id]?.result ?? '', visaNo: r.outcomes[t.id]?.visaNo ?? '', validFrom: r.outcomes[t.id]?.validFrom ?? '', validTo: r.outcomes[t.id]?.validTo ?? '', reason: r.outcomes[t.id]?.reason ?? '' }])));
  const [note, setNote] = useState('');
  const active = ['review', 'info', 'process', 'done'].includes(r.status);
  const embDirty = JSON.stringify(emb) !== JSON.stringify(r.embassy);
  if (!['submitted', 'review', 'info', 'process', 'done'].includes(r.status)) return null;
  return (
    <>
      {r.status === 'submitted' && canEdit && <section className="sheet desk" style={{ marginTop: 16 }}>
        <h2>Accept this request</h2>
        <div className="grid">
          <label className="fld"><span>Assign to</span><select value={acc.assignedId} onChange={(e) => setAcc({ ...acc, assignedId: e.target.value })}><option value="">Me</option>{users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></label>
          <label className="chk" style={{ alignSelf: 'end' }}><input type="checkbox" checked={acc.invoice} onChange={(e) => setAcc({ ...acc, invoice: e.target.checked })} />Create the booking and its draft invoice ({money(r.price?.total ?? 0)})</label>
        </div>
        <p className="hint">Accepting starts the review: the checklist steps get their due dates, the client is told, and the CRM opportunity moves to Qualified.</p>
        <div className="dlg-actions"><button className="btn primary" disabled={!!busy} onClick={() => act('accept', acc, 'Accepted.')}>Accept and start the review</button></div>
      </section>}

      {active && <section className="sheet desk" style={{ marginTop: 16 }}>
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end' }}>
          <label className="fld" style={{ minWidth: 220 }}><span>Assigned to</span>
            <select value={r.assignedId} disabled={!canEdit} onChange={(e) => act('assign', { userId: e.target.value }, 'Assigned.')}>{!r.assignedId && <option value="">Nobody</option>}{users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></label>
          <span className="muted">Accepted {fmtDateTime(r.acceptedAt)}</span>
          {r.bookingId && <Link className="btn" href={`/bookings/${r.bookingId}`}>Booking {r.bookingRef}</Link>}
          {r.invoiceId && <Link className="btn" href={`/invoicing/${r.invoiceId}`}>Invoice</Link>}
        </div>
      </section>}

      {(r.status === 'review' || r.status === 'process') && canEdit && <section className="sheet desk" style={{ marginTop: 16 }}>
        <h2>Ask the client for information</h2>
        <p className="hint" style={{ marginTop: 0 }}>Mark items as “Needs fixing” with a note (next to each item above), add anything else here, and send one message. The client can then change those answers and files, and send it back.</p>
        <textarea rows={2} style={{ width: '100%' }} placeholder="Anything else you need (optional)" value={ask} onChange={(e) => setAsk(e.target.value)} />
        <div className="dlg-actions">
          <button className="btn" disabled={!!busy || (!fixCount && !ask.trim())} onClick={async () => { await act('ask', { text: ask, via: 'whatsapp' }, 'Asked. WhatsApp opens with the message.'); setAsk(''); }}>Send, and by WhatsApp</button>
          <button className="btn primary" disabled={!!busy || (!fixCount && !ask.trim())} onClick={async () => { await act('ask', { text: ask }, 'Sent to the client.'); setAsk(''); }}>Send the request for information{fixCount ? ` (${fixCount} item${fixCount === 1 ? '' : 's'})` : ''}</button>
        </div>
      </section>}
      {r.status === 'info' && <section className="sheet desk" style={{ marginTop: 16 }}>
        <h2>Waiting for the client</h2>
        <p className="hint" style={{ marginTop: 0 }}>{r.contactType === 'customer' ? 'This customer has no portal: update the answers and files above with what they send you, then continue.' : 'The agency is updating the request in the portal. When they send it back, it returns to you. You can also update it yourself and continue.'}</p>
        {canEdit && <div className="dlg-actions"><button className="btn" disabled={!!busy} onClick={() => act('resubmit', {}, 'Back to review.')}>Continue without waiting</button></div>}
      </section>}

      {active && <section className="sheet desk" style={{ marginTop: 16 }}>
        <h2>{online ? 'Online application' : 'Embassy / VFS application'}</h2>
        {product?.applyUrl && <p className="hint" style={{ marginTop: 0 }}>Apply at <a className="link" href={product.applyUrl} target="_blank" rel="noreferrer">{product.applyName || product.applyUrl}</a></p>}
        <div className="grid">
          <label className="fld"><span>{online ? 'Government portal' : 'Embassy or VFS centre'}</span><input value={emb.where} disabled={!canEdit || r.status === 'done'} onChange={(e) => setEmb({ ...emb, where: e.target.value })} /></label>
          <label className="fld"><span>Application number</span><input value={emb.appRef} disabled={!canEdit || r.status === 'done'} onChange={(e) => setEmb({ ...emb, appRef: e.target.value })} /></label>
          {!online && <>
            <label className="fld"><span>Appointment date</span><input type="date" value={emb.appointmentDate} disabled={!canEdit || r.status === 'done'} onChange={(e) => setEmb({ ...emb, appointmentDate: e.target.value })} /></label>
            <label className="fld"><span>Appointment place</span><input value={emb.appointmentPlace} disabled={!canEdit || r.status === 'done'} onChange={(e) => setEmb({ ...emb, appointmentPlace: e.target.value })} /></label>
          </>}
          <label className="fld"><span>Applied on</span><input type="date" value={emb.lodgedDate} disabled={!canEdit || r.status === 'done'} onChange={(e) => setEmb({ ...emb, lodgedDate: e.target.value })} /></label>
          <label className="fld"><span>Government fee paid on</span><input type="date" value={emb.paidDate} disabled={!canEdit || r.status === 'done'} onChange={(e) => setEmb({ ...emb, paidDate: e.target.value })} /></label>
          <label className="fld"><span>Payment reference (optional)</span><input value={emb.payRef} disabled={!canEdit || r.status === 'done'} onChange={(e) => setEmb({ ...emb, payRef: e.target.value })} /></label>
          <label className="fld"><span>Decision expected</span><input type="date" value={emb.expectedDate} disabled={!canEdit || r.status === 'done'} onChange={(e) => setEmb({ ...emb, expectedDate: e.target.value })} /></label>
        </div>
        {canEdit && r.status !== 'done' && <div className="dlg-actions">
          <button className="btn" disabled={!!busy || !embDirty} onClick={() => act('embassy', emb, 'Saved.')}>Save</button>
          {r.status === 'review' && <button className="btn primary" disabled={!!busy} onClick={() => act('embassy', { ...emb, lodge: true }, 'Marked as applied: the client is told.')}>{online ? 'Application submitted online' : 'Application submitted to the embassy'}</button>}
        </div>}
      </section>}

      {(r.status === 'process' || r.status === 'done') && <section className="sheet desk" style={{ marginTop: 16 }}>
        <h2>Outcome</h2>
        {r.travellers.map((t) => {
          const o = oc[t.id] ?? { result: '', visaNo: '', validFrom: '', validTo: '', reason: '' };
          const set = (x: Partial<typeof o>) => setOc({ ...oc, [t.id]: { ...o, ...x } });
          const files = r.docs.filter((d) => d.reqKey === VISA_FILE && d.travellerId === t.id);
          const saved = r.outcomes[t.id];
          return (
            <div key={t.id} className="vcard">
              <h3>{travellerName(t)} {saved && <span className={`badge ${saved.result === 'approved' ? 'b-green' : 'b-red'}`}>{saved.result === 'approved' ? 'Approved' : 'Refused'}</span>}</h3>
              {files.map((f) => <FilePreview key={f.id} file={f} url={fileUrl(f)} onRemove={canEdit ? () => removeFile(f) : undefined} />)}
              {canEdit && <label className="fld"><span>Upload the visa (PDF, JPG or PNG)</span><input type="file" accept=".pdf,.jpg,.jpeg,.png" disabled={!!busy} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) upload(t.id, f); }} /></label>}
              <div className="grid">
                <label className="fld"><span>Result</span><select value={o.result} disabled={!canEdit} onChange={(e) => set({ result: e.target.value })}><option value="">Not decided yet</option><option value="approved">Approved</option><option value="refused">Refused</option></select></label>
                {o.result === 'approved' && <>
                  <label className="fld"><span>Visa number</span><input value={o.visaNo} disabled={!canEdit} onChange={(e) => set({ visaNo: e.target.value })} /></label>
                  <label className="fld"><span>Valid from</span><input type="date" value={o.validFrom} disabled={!canEdit} onChange={(e) => set({ validFrom: e.target.value })} /></label>
                  <label className="fld"><span>Valid until</span><input type="date" value={o.validTo} disabled={!canEdit} onChange={(e) => set({ validTo: e.target.value })} /></label>
                </>}
                {o.result === 'refused' && <label className="fld wide"><span>Reason (the embassy’s, if given)</span><input value={o.reason} disabled={!canEdit} onChange={(e) => set({ reason: e.target.value })} /></label>}
              </div>
              {canEdit && (o.result || saved) && <div className="dlg-actions"><button className="btn primary" disabled={!!busy} onClick={() => act('outcome', { travellerId: t.id, ...o }, o.result ? 'Outcome saved: the client is told.' : 'Outcome removed.')}>{o.result ? 'Save the outcome' : 'Remove the outcome'}</button></div>}
            </div>
          );
        })}
        <p className="hint">When every traveller has an outcome, the request is completed and its opportunity is won (or lost if all were refused). Refusals keep the fee by default; issue a credit note from the invoice if you refund.</p>
      </section>}

      {active && !r.steps.length && r.status !== 'done' && canEdit && <section className="sheet desk" style={{ marginTop: 16 }}>
        <h2>Our checklist</h2>
        <p className="hint" style={{ marginTop: 0 }}>This request has no checklist: it was accepted before its visa product had one, or the product has none yet.</p>
        <div className="dlg-actions"><button className="btn" disabled={!!busy} onClick={() => act('checklist', {}, 'Checklist added.')}>Add the product’s checklist</button></div>
      </section>}
      {active && r.steps.length > 0 && <section className="sheet desk" style={{ marginTop: 16 }}>
        <h2>Our checklist</h2>
        <ul className="steps">{r.steps.map((s) => (
          <li key={s.id} className={s.done ? 'done' : s.due && s.due < today() ? 'late' : ''}>
            <label className="chk"><input type="checkbox" checked={s.done} disabled={!canEdit || !!busy} onChange={(e) => act('step', { stepId: s.id, done: e.target.checked })} />{s.title}</label>
            <span className="muted">{s.done ? `done ${fmtDateTime(s.doneAt)} by ${s.doneBy}` : `${s.due ? `due ${fmtDate(s.due)}` : 'no due date'}${s.userName ? ` · ${s.userName}` : ''}${s.followUp && s.due ? ' · on the dashboard and calendar' : ''}`}</span>
          </li>))}</ul>
      </section>}

      {active && <section className="sheet desk" style={{ marginTop: 16 }}>
        <h2>Internal notes</h2>
        <p className="hint" style={{ marginTop: 0 }}>Only your team sees these.</p>
        {r.notes.map((n, i) => <div key={i} className="vnote"><b>{n.by}</b> <span className="muted">{fmtDateTime(n.at)}</span><div className="pre">{n.text}</div></div>)}
        {canEdit && <><textarea rows={2} style={{ width: '100%' }} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Add a note" />
          <div className="dlg-actions"><button className="btn" disabled={!note.trim() || !!busy} onClick={async () => { await act('note', { text: note }); setNote(''); }}>Add note</button></div></>}
      </section>}
    </>
  );
}
