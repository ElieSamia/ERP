'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api } from '@/lib/client';
import { LEAD_STAGES } from '@/lib/constants';
import type { Lead } from '@/lib/types';
import { TextField, NumberField, SelectField, TextArea } from './Fields';
import { CustomerPicker } from './CustomerPicker';
import { ActivityPanel } from './ActivityPanel';
import { useToast } from './Toast';

type Draft = Omit<Lead, 'id'>;
const EMPTY: Draft = { title: '', contactId: '', contactName: '', stage: 'new', destination: '', travelDate: '', pax: 1, budget: 0, notes: '' };

export function LeadForm({ initial }: { initial?: Lead }) {
  const [fuUndo, setFuUndo] = useState(false);
  const router = useRouter();
  const toast = useToast();
  const [saved, setSaved] = useState<Draft>(initial ?? EMPTY);
  const [l, setL] = useState<Draft>(initial ?? EMPTY);
  const [busy, setBusy] = useState(false);
  const [tick, setTick] = useState(0);
  const dirty = JSON.stringify(l) !== JSON.stringify(saved);
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setL({ ...l, [k]: v });
  const payload = () => ({ title: l.title, contactId: l.contactId, stage: l.stage, destination: l.destination, travelDate: l.travelDate, pax: l.pax, budget: l.budget, notes: l.notes });

  async function save() {
    setBusy(true);
    try {
      if (initial) {
        const r = await api<Lead>(`/api/leads/${initial.id}`, 'PATCH', payload());
        setSaved(r); setL(r); setTick((t) => t + 1); toast('Opportunity saved.'); router.refresh();
      } else {
        const r = await api<Lead>('/api/leads', 'POST', payload());
        toast('Opportunity saved.'); router.push(`/crm/${r.id}`); router.refresh();
      }
    } catch (e) { toast((e as Error).message, 'err'); } finally { setBusy(false); }
  }
  async function setStage(stage: Draft['stage']) {
    if (!initial) return set('stage', stage);
    try {
      const r = await api<Lead>(`/api/leads/${initial.id}`, 'PATCH', { stage });
      setSaved({ ...saved, stage: r.stage }); setL({ ...l, stage: r.stage }); setTick((t) => t + 1); router.refresh();
      toast(stage === 'lost' ? 'Marked as lost.' : 'Stage updated.');
    } catch (e) { toast((e as Error).message, 'err'); }
  }
  async function convert() {
    if (!initial) return;
    if (dirty) return toast('Save your changes first.', 'err');
    try {
      const b = await api<{ id: string; ref: string }>(`/api/leads/${initial.id}/convert`, 'POST');
      toast(`Booking ${b.ref} created.`); router.push(`/bookings/${b.id}`); router.refresh();
    } catch (e) { toast((e as Error).message, 'err'); }
  }
  async function remove() {
    if (!initial || !window.confirm('Delete this opportunity? This can’t be undone.')) return;
    try { await api(`/api/leads/${initial.id}`, 'DELETE'); toast('Opportunity deleted.'); router.push('/crm'); router.refresh(); }
    catch (e) { toast((e as Error).message, 'err'); }
  }

  return (
    <>
      <div className="cp">
        <div className="crumbs"><Link className="crumb" href="/crm">CRM</Link><span className="sep">/</span><span>{initial ? `${initial.ref ? `${initial.ref} · ` : ''}${saved.title}` : 'New opportunity'}</span></div>
        <div className="cp-actions">
          {dirty && <span className="dirty">Unsaved changes</span>}
          <button className="btn primary" onClick={save} disabled={busy || (!!initial && !dirty)}>{busy ? 'Saving…' : 'Save'}</button>
          {initial ? (dirty && <button className="btn" onClick={() => setL(saved)}>Discard</button>) : <Link className="btn" href="/crm">Cancel</Link>}
          {initial && initial.bookingId && <Link className="btn" href={`/bookings/${initial.bookingId}`}>Open booking {initial.bookingRef}</Link>}
          {initial?.visaRequestId && <Link className="btn" href={`/visas/requests/${initial.visaRequestId}`}>Open visa request {initial.visaRef}</Link>}
          {initial && !initial.visaRequestId && !initial.requestId && saved.stage !== 'lost' && saved.stage !== 'won' && <Link className="btn" href={`/visas/requests/new?lead=${initial.id}`}>Start visa request</Link>}
          {initial && !initial.bookingId && saved.stage !== 'lost' && <button className="btn" onClick={convert}>Convert to booking</button>}
          {initial && saved.stage !== 'lost' && saved.stage !== 'won' && <button className="btn" onClick={() => setStage('lost')}>Mark as lost</button>}
          {initial && <button className="btn ghost" onClick={remove}>Delete</button>}
        </div>
        <div className="cp-tools">
          <ol className="statusbar" aria-label="Stage">
            {LEAD_STAGES.map(([k, lb]) => (
              <li key={k} className={k === l.stage ? 'on' : ''} aria-current={k === l.stage ? 'step' : undefined}>
                {initial && k !== l.stage ? <button className="stagebtn" onClick={() => setStage(k)}>{lb}</button> : lb}
              </li>
            ))}
          </ol>
        </div>
      </div>
      <div className="recpage">
        <div className="recmain">
          {initial?.requestId && <p className="banner">From the B2B portal. Moving this opportunity also updates the customer’s request: Qualified starts the review, Won creates the booking and Lost declines it. Send quotes from the <Link className="link" href={`/b2b/requests/${initial.requestId}`}>portal request</Link>.</p>}
          {initial?.visaRequestId && <p className="banner">Follows visa request <Link className="link" href={`/visas/requests/${initial.visaRequestId}`}>{initial.visaRef}</Link>: its total, travellers and travel date update here, its messages appear in the activity, and a cancelled request marks an opportunity it created as lost.</p>}
          {initial?.enquiry && <EnquiryPanel e={initial.enquiry} />}
          <section className="sheet">
            <div className="grid">
              <TextField id="f-title" label="Opportunity" wide value={l.title} onChange={(v) => set('title', v)} />
              <CustomerPicker value={l.contactId} name={l.contactName || ''} onChange={(id, name) => setL({ ...l, contactId: id, contactName: name })} disabled={!!initial?.requestId || !!initial?.visaRequestId} />
              {!initial && <SelectField id="f-stage" label="Stage" value={l.stage} options={LEAD_STAGES} onChange={(v) => set('stage', v as Draft['stage'])} />}
              <TextField id="f-dest" label="Destination" value={l.destination} onChange={(v) => set('destination', v)} />
              <TextField id="f-date" label="Travel date" type="date" value={l.travelDate} onChange={(v) => set('travelDate', v)} />
              <NumberField id="f-pax" label="Travellers" value={l.pax} onChange={(v) => set('pax', Math.round(v))} />
              <NumberField id="f-budget" label="Budget (USD)" step="0.01" value={l.budget} onChange={(v) => set('budget', v)} />
              <TextField id="f-fu" label="Follow up on" type="date" value={l.followUpDate ?? ''} onChange={(v) => setL({ ...l, followUpDate: v })} />
              <TextField id="f-fun" label="About (for example: call back about hotel options)" value={l.followUpNote ?? ''} onChange={(v) => setL({ ...l, followUpNote: v })} />
              {initial && (initial.followUpDate || fuUndo) && <div className="wide addrow" style={{ marginTop: -4 }}>
                {initial.followUpDate && l.followUpDate === initial.followUpDate && <button className="btn" type="button" onClick={async () => {
                  try { const r = await api<{ followUpDate: string; followUpNote: string }>(`/api/leads/${initial.id}/followup`, 'POST', { action: 'done' }); setL({ ...l, followUpDate: r.followUpDate, followUpNote: r.followUpNote }); initial.followUpDate = r.followUpDate; initial.followUpNote = r.followUpNote; setFuUndo(true); toast('Follow-up marked done and noted in the activity.'); router.refresh(); }
                  catch (e) { toast((e as Error).message, 'err'); }
                }}>Mark follow-up done</button>}
                {fuUndo && <button className="linkbtn" type="button" onClick={async () => {
                  try { const r = await api<{ followUpDate: string; followUpNote: string }>(`/api/leads/${initial.id}/followup`, 'POST', { action: 'undo' }); setL({ ...l, followUpDate: r.followUpDate, followUpNote: r.followUpNote }); initial.followUpDate = r.followUpDate; initial.followUpNote = r.followUpNote; setFuUndo(false); router.refresh(); }
                  catch (e) { toast((e as Error).message, 'err'); }
                }}>Undo</button>}
              </div>}
              <TextArea id="f-notes" label="Notes" rows={4} value={l.notes} onChange={(v) => set('notes', v)} />
            </div>
          </section>
        </div>
        {initial ? <ActivityPanel model="lead" id={initial.id} refreshKey={tick} /> :
          <aside className="chatter"><h3>Activity</h3><p className="muted" style={{ margin: 0 }}>Nothing is saved until you select Save. The activity log starts then.</p></aside>}
      </div>
    </>
  );
}

/** The original request from the website, a partner or WhatsApp, as it arrived. */
function EnquiryPanel({ e }: { e: NonNullable<Lead['enquiry']> }) {
  const d = (iso?: string) => (iso ? iso.split('-').reverse().join('/') : '');
  const rows: [string, React.ReactNode][] = [
    ['Request ID', <b key="r">{e.requestId}</b>],
    ['From', `${e.source}${e.channel === 'whatsapp' ? ', by WhatsApp' : ', by form'}${e.alsoVia?.length ? ` (also received by ${e.alsoVia.map((x) => (x === 'whatsapp' ? 'WhatsApp' : 'form')).join(', ')})` : ''}`],
    ...(e.page?.name ? [['Page', e.page.url ? <a key="p" className="link" href={e.page.url} target="_blank" rel="noopener noreferrer">{e.page.name} ({e.page.type})</a> : `${e.page.name} (${e.page.type})`] as [string, React.ReactNode]] : []),
    ...(e.formType === 'package' ? [
      ['Package', `${e.packageName}${e.packageId ? ` (${e.packageId})` : ''}${e.page?.price ? `, from $${e.page.price} per person` : ''}`],
      ['Dates', `${d(e.departureDate) || '—'}${e.nights ? ` for ${e.nights} nights, back ${d(e.returnDate)}` : ''}`],
      ['Travellers', `${e.adults ?? 0} adult${e.adults === 1 ? '' : 's'}${e.children ? `, ${e.children} child${e.children === 1 ? '' : 'ren'}` : ''}${e.departureCity ? `, from ${e.departureCity}` : ''}`],
      ...(e.roomType ? [['Room', `${e.rooms && e.rooms > 1 ? `${e.rooms} × ` : ''}${e.roomType}`] as [string, React.ReactNode]] : []),
    ] as [string, React.ReactNode][] : [['Subject', e.subject || '—'] as [string, React.ReactNode]]),
    ...(e.submittedAt ? [['Sent', e.submittedAt] as [string, React.ReactNode]] : []),
    ...(e.utm ? [['Campaign', e.utm] as [string, React.ReactNode]] : []),
  ];
  return (
    <section className="sheet" style={{ marginBottom: 16 }}>
      <h2>Enquiry</h2>
      <table className="kv"><tbody>{rows.map(([k, v]) => <tr key={k}><th>{k}</th><td>{v}</td></tr>)}</tbody></table>
      {(e.message || e.notes) && <p style={{ whiteSpace: 'pre-wrap', margin: '10px 0 0' }}>{e.message || e.notes}</p>}
      {e.budgetEstimated && <p className="hint">The budget below is an estimate: the package’s starting price × adults.</p>}
    </section>
  );
}
