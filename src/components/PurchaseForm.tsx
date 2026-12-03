'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api } from '@/lib/client';
import { PO_STATES, docTotals, fmtDate, money, todayISO, type Finance } from '@/lib/constants';
import type { Option, Purchase } from '@/lib/types';
import { TextField, TextArea, SelectField, ReadOnly } from './Fields';
import { TaxLines } from './TaxLines';
import { PaymentBox } from './PaymentBox';
import { CreditPanel } from './CreditPanel';
import { ActivityPanel } from './ActivityPanel';
import { DocumentsPanel, uploadDoc } from './DocumentsPanel';
import { Modal } from './Modal';
import { Thread } from './RequestParts';
import { useToast } from './Toast';

type Draft = Pick<Purchase, 'supplierId' | 'orderDate' | 'billRef' | 'billDate' | 'lines' | 'notes'>;
const pick = (p: Purchase): Draft => ({ supplierId: p.supplierId, orderDate: p.orderDate, billRef: p.billRef, billDate: p.billDate, lines: p.lines, notes: p.notes });
const EMPTY: Draft = { supplierId: '', orderDate: todayISO(), billRef: '', billDate: '', lines: [], notes: '' };

export function PurchaseForm({ initial, finance, suppliers, supplierPortal = false, targets = [] }: { initial?: Purchase; finance: Finance; suppliers: Option[]; supplierPortal?: boolean; targets?: { id: string; ref: string; balance: number }[] }) {
  const router = useRouter();
  const toast = useToast();
  const [po, setPo] = useState(initial);
  const [saved, setSaved] = useState(initial ? pick(initial) : EMPTY);
  const [f, setF] = useState(initial ? pick(initial) : EMPTY);
  const [tick, setTick] = useState(0);
  const [busy, setBusy] = useState(false);
  const [bill, setBill] = useState<null | { billRef: string; billDate: string; dueDate: string }>(null);
  const [bf, setBf] = useState({ billRef: initial?.billRef ?? '', billDate: initial?.billDate ?? '', dueDate: initial?.dueDate ?? '', notes: initial?.notes ?? '' });
  const [billFile, setBillFile] = useState<File | null>(null);
  const [docKey, setDocKey] = useState(0);
  const status = po?.status ?? 'draft';
  const editable = status === 'draft' || status === 'confirmed';
  const dirty = JSON.stringify(f) !== JSON.stringify(saved);
  const t = docTotals(f.lines, po?.payments ?? []);
  const apply = (r: Purchase) => { setPo(r); setSaved(pick(r)); setF(pick(r)); setBf({ billRef: r.billRef, billDate: r.billDate, dueDate: r.dueDate ?? '', notes: r.notes }); setTick((x) => x + 1); router.refresh(); };
  const billed = status === 'billed' || status === 'paid';
  // Dates and notes of a bill can be corrected until something is paid, credited or reconciled on it.
  const billOpen = status === 'billed' && !(po?.payments ?? []).some((x) => !x.cancelled);
  const billDirty = !!po && (bf.billRef !== po.billRef || bf.billDate !== po.billDate || bf.dueDate !== (po.dueDate ?? '') || bf.notes !== po.notes);

  async function save() {
    setBusy(true);
    try {
      if (po) { apply(await api<Purchase>(`/api/purchases/${po.id}`, 'PATCH', f)); toast('Order saved.'); }
      else { const r = await api<Purchase>('/api/purchases', 'POST', f); toast(`${r.ref} created.`); router.push(`/purchasing/${r.id}`); router.refresh(); }
    } catch (e) { toast((e as Error).message, 'err'); } finally { setBusy(false); }
  }
  async function act(body: Record<string, unknown>, msg: string) {
    if (!po) return;
    if (dirty) return toast('Save your changes first.', 'err');
    try {
      if (body.action === 'bill' && billFile) {
        // Attach the bill first, so a failed upload doesn't leave a recorded bill without its file.
        await uploadDoc('purchase', po.id, billFile, 'bill');
      }
      let r: Purchase;
      try { r = await api<Purchase>(`/api/purchases/${po.id}/action`, 'POST', body); }
      catch (e) {
        // The same bill number from this supplier is already recorded: ask, then record anyway if confirmed.
        if (!/already recorded on/.test((e as Error).message) || !window.confirm((e as Error).message)) throw e;
        r = await api<Purchase>(`/api/purchases/${po.id}/action`, 'POST', { ...body, allowDuplicate: true });
      }
      apply(r); setDocKey((k) => k + 1); toast(billFile && body.action === 'bill' ? 'Supplier bill recorded and attached.' : msg); setBill(null); setBillFile(null);
    } catch (e) { toast((e as Error).message, 'err'); }
  }
  async function remove() {
    if (!po || !window.confirm(`Delete ${po.ref}?`)) return;
    try { await api(`/api/purchases/${po.id}`, 'DELETE'); toast('Deleted.'); router.push('/purchasing'); router.refresh(); }
    catch (e) { toast((e as Error).message, 'err'); }
  }
  async function pay(p: { date: string; amount: number; method: string; accountId: string }) {
    if (!po) return;
    try {
      const r = await api<{ purchase: Purchase; paymentId: string }>(`/api/purchases/${po.id}/payments`, 'POST', p);
      apply(r.purchase); toast('Payment recorded.');
      window.open(`/print/voucher/${po.id}/${r.paymentId}`, '_blank', 'noopener');
    } catch (e) { toast((e as Error).message, 'err'); throw e; }
  }

  return (
    <>
      <div className="cp">
        <div className="crumbs"><Link className="crumb" href="/purchasing">Purchasing</Link><span className="sep">/</span><span>{po?.ref ?? 'New request for quotation'}</span></div>
        <div className="cp-actions">
          {dirty && <span className="dirty">Unsaved changes</span>}
          {editable && <button className="btn primary" onClick={save} disabled={busy || (!!po && !dirty)}>{busy ? 'Saving…' : 'Save'}</button>}
          {po ? (dirty && <button className="btn" onClick={() => setF(saved)}>Discard</button>) : <Link className="btn" href="/purchasing">Cancel</Link>}
          {po && status === 'draft' && <button className="btn" onClick={() => act({ action: 'confirm' }, 'Purchase order confirmed.')}>Confirm order</button>}
          {po && status === 'confirmed' && <button className="btn" onClick={() => setBill({ billRef: f.billRef, billDate: f.billDate || todayISO(), dueDate: '' })}>Record supplier bill</button>}
          {po && billOpen && <button className="btn" onClick={() => window.confirm(`Remove the recorded bill and go back to the purchase order? Its accounting entry is removed, and the lines become editable again.`) && act({ action: 'unbill' }, 'Back to purchase order.')}>Back to purchase order</button>}
          {po && editable && <button className="btn" onClick={() => window.confirm('Cancel this order?') && act({ action: 'cancel' }, 'Order cancelled.')}>Cancel order</button>}
          {po && status === 'cancelled' && <button className="btn" onClick={() => act({ action: 'draft' }, 'Back to request for quotation.')}>Reset to request</button>}
          {po && <a className="btn" href={`/print/po/${po.id}`} target="_blank" rel="noopener">Print purchase order</a>}
          {po && status === 'draft' && <button className="btn ghost" onClick={remove}>Delete</button>}
        </div>
        <div className="cp-tools">
          <ol className="statusbar" aria-label="Status">
            {PO_STATES.filter(([k]) => k !== 'cancelled' || status === 'cancelled').map(([k, l]) => <li key={k} className={`${k === status ? 'on' : ''} ${k === 'cancelled' ? 'cancel' : ''}`}>{l}</li>)}
          </ol>
        </div>
      </div>
      <div className="recpage">
        <div className="recmain">
          <section className="sheet">
            <div className="grid">
              {editable && (!po || status === 'draft')
                ? <SelectField id="p-sup" label="Supplier" value={f.supplierId} options={[['', 'Choose…'], ...suppliers.map((s) => [s.id, s.name] as [string, string])]} onChange={(v) => setF({ ...f, supplierId: v })} />
                : <ReadOnly label="Supplier">{po?.supplierName}</ReadOnly>}
              <ReadOnly label="For booking">{po?.bookingId ? <Link className="link" href={`/bookings/${po.bookingId}`}>{po.bookingRef}</Link> : 'None'}</ReadOnly>
              <TextField id="p-date" label="Order date" type="date" value={f.orderDate} onChange={(v) => setF({ ...f, orderDate: v })} disabled={!editable} />
              {!billed && <TextField id="p-billref" label="Supplier bill number" value={f.billRef} onChange={(v) => setF({ ...f, billRef: v })} disabled={!editable} />}
              {!billed && <TextArea id="p-notes" label="Notes printed on the order" value={f.notes} onChange={(v) => setF({ ...f, notes: v })} disabled={!editable} />}
            </div>
          </section>
          {po && billed && (
            <section className="sheet">
              <div className="cp" style={{ marginBottom: 8 }}><h2 style={{ margin: 0 }}>Supplier bill</h2>
                {billDirty && <div className="cp-actions"><button className="btn" onClick={() => setBf({ billRef: po.billRef, billDate: po.billDate, dueDate: po.dueDate ?? '', notes: po.notes })}>Discard</button><button className="btn primary" onClick={() => act({ action: 'editBill', ...bf }, 'Bill details saved.')}>Save bill details</button></div>}</div>
              <div className="grid">
                <TextField id="b2-ref" label="Supplier bill number" value={bf.billRef} onChange={(v) => setBf({ ...bf, billRef: v })} />
                <TextField id="b2-date" label="Bill date" type="date" value={bf.billDate} onChange={(v) => setBf({ ...bf, billDate: v })} disabled={!billOpen} />
                <TextField id="b2-due" label="Due date" type="date" value={bf.dueDate} onChange={(v) => setBf({ ...bf, dueDate: v })} disabled={!billOpen} />
                <TextArea id="b2-notes" label="Notes printed on the order" value={bf.notes} onChange={(v) => setBf({ ...bf, notes: v })} disabled={!billOpen} />
              </div>
              <p className="hint">{billOpen ? 'Until something is paid on it, the bill’s dates and notes can be corrected here; to change amounts, use Back to purchase order. Every change is kept in the activity and the audit log.' : 'Something is paid, credited or reconciled on this bill, so its dates and amounts stay as they are. The bill number can still be added or corrected.'}</p>
            </section>
          )}
          <section className="sheet">
            <h2>Purchased services</h2>
            <TaxLines lines={f.lines} onChange={(lines) => setF({ ...f, lines })} editable={editable} amountLabel="Cost excl. VAT" vatFor={() => 0} payments={po?.payments ?? []} />
          </section>
          {po && (po.supplierAck || po.supplierBill || po.thread.length > 0 || status === 'confirmed') && (
            <section className="sheet">
              <h2>Supplier portal</h2>
              <p style={{ margin: '0 0 8px' }}>{po.supplierAck
                ? <><span className="badge b-green">Confirmed by the supplier</span> {po.supplierAck.by}, {fmtDate(po.supplierAck.at.slice(0, 10))}{po.supplierAck.ref && <>, their reference <b>{po.supplierAck.ref}</b></>}</>
                : supplierPortal ? <span className="badge b-amber">Not confirmed by the supplier yet</span> : <span className="badge">This supplier doesn’t use the portal</span>}</p>
              {po.supplierBill && (
                <p className="banner" style={{ margin: '8px 0' }}>
                  The supplier uploaded bill <b>{po.supplierBill.ref}</b> of {fmtDate(po.supplierBill.date)} for <b>{money(po.supplierBill.amount)}</b>{Math.abs(po.supplierBill.amount - t.total) > 0.009 ? `, which differs from the order total of ${money(t.total)}` : ''}. It’s under Supplier documents.
                  {status === 'confirmed' && <> <button className="btn" onClick={() => setBill({ billRef: po.supplierBill!.ref, billDate: po.supplierBill!.date, dueDate: '' })}>Record this bill</button></>}
                </p>
              )}
              <p className="hint" style={{ margin: 0 }}>{supplierPortal ? 'Suppliers with portal access see confirmed orders, can confirm them, write to you and upload their bill. Their confirmation is for your information only.' : 'Work with this supplier by email or phone as usual, and send the order with Print, then Share by email. To let them confirm orders and upload bills themselves, give their contact portal access and invite them.'}</p>
            </section>
          )}
          {po && <Thread messages={po.thread} mine="staff" canWrite={status !== 'draft'} placeholder="Write to the supplier"
            onSend={async (text) => { try { apply(await api<Purchase>(`/api/purchases/${po.id}/messages`, 'POST', { text })); } catch (e) { toast((e as Error).message, 'err'); throw e; } }} />}
          {po && <DocumentsPanel key={docKey} model="purchase" id={po.id} docs={po.docs} defaultKind="bill" title="Supplier documents" showPortal
            emptyText="No documents yet. Attach the supplier’s bill, quote or confirmation here." onChange={() => setTick((x) => x + 1)} />}
          {po && (status === 'billed' || status === 'paid') && (
            <PaymentBox title="Payments to supplier" payments={po.payments} accounts={finance.accounts} balance={t.balance} canPay={status === 'billed'}
              onCancel={async (p, reason) => { try { apply(await api<Purchase>(`/api/purchases/${po.id}/payments/${p.id}/cancel`, 'POST', { reason })); toast('Payment cancelled.'); } catch (e) { toast((e as Error).message, 'err'); } }}
              onPay={pay} printHref={(p) => `/print/voucher/${po.id}/${p.id}`} printLabel="Print voucher" emptyText="No payments yet." />
          )}
          {po && (status === 'billed' || status === 'paid') && <CreditPanel side="supplier" docId={po.id} docRef={po.billRef || po.ref} currency="USD" lines={po.lines} open accounts={finance.accounts} targets={targets} onChange={async () => apply(await api<Purchase>(`/api/purchases/${po.id}`))} />}
        </div>
        {po ? <ActivityPanel model="purchase" id={po.id} refreshKey={tick} /> : <aside className="chatter"><h3>Activity</h3><p className="muted" style={{ margin: 0 }}>Nothing is saved until you select Save.</p></aside>}
      </div>
      {bill && (
        <Modal title="Record the supplier’s bill" onClose={() => { setBill(null); setBillFile(null); }}>
          <div className="grid">
            <TextField id="b-ref" label="Supplier bill number" value={bill.billRef} onChange={(v) => setBill({ ...bill, billRef: v })} />
            <TextField id="b-date" label="Bill date" type="date" value={bill.billDate} onChange={(v) => setBill({ ...bill, billDate: v })} />
            <TextField id="b-due" label="Due date (empty: from the supplier’s payment terms)" type="date" value={bill.dueDate} onChange={(v) => setBill({ ...bill, dueDate: v })} />
          </div>
          <label className="fld" htmlFor="b-file" style={{ marginTop: 12 }}><span>Attach the bill (optional), image or PDF up to 4 MB</span>
            <input id="b-file" type="file" accept="image/jpeg,image/png,image/webp,application/pdf" className="filein" onChange={(e) => setBillFile(e.target.files?.[0] ?? null)} /></label>
          <p className="hint">The order total is what you owe. Adjust the lines first if the bill differs from the order. You can also attach or replace the bill later under Supplier documents.</p>
          <div className="dlg-actions"><button className="btn" onClick={() => setBill(null)}>Cancel</button><button className="btn primary" onClick={() => act({ action: 'bill', billRef: bill.billRef, billDate: bill.billDate, ...(bill.dueDate ? { dueDate: bill.dueDate } : {}) }, 'Supplier bill recorded.')}>Record bill</button></div>
        </Modal>
      )}
    </>
  );
}
