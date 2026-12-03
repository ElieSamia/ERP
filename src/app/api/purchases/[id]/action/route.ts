import { z } from 'zod';
import { notifyOrder } from '@/lib/notify';
import { db } from '@/lib/db';
import { handle, HttpError, oid, requireUser } from '@/lib/api';
import { docTotals, getPurchase } from '@/lib/finance';
import { logActivity } from '@/lib/activity';
import { waNotify } from '@/lib/wanotify';
import { addOrderMessage } from '@/lib/portal';
import { addDays, fmtDate, todayISO } from '@/lib/constants';
import { getFinance } from '@/lib/finance';
import { audit } from '@/lib/audit';

const schema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('confirm') }),
  z.object({ action: z.literal('bill'), billRef: z.string().trim().max(80).default(''), billDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), allowDuplicate: z.boolean().default(false) }),
  // Correcting a recorded bill: the number any time; dates and notes while nothing is paid on it.
  z.object({ action: z.literal('editBill'), billRef: z.string().trim().max(80), billDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a valid date.'), dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a valid date.'), notes: z.string().max(4000).default(''), allowDuplicate: z.boolean().default(false) }),
  z.object({ action: z.literal('unbill') }),
  z.object({ action: z.literal('cancel') }),
  z.object({ action: z.literal('draft') }),
]);

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const user = await requireUser();
    const id = (await params).id;
    const body = schema.parse(await req.json());
    const d = await db();
    const p = await d.collection('purchases').findOne({ _id: oid(id) });
    if (!p) throw new HttpError(404, 'Purchase order not found.');
    const set: Record<string, unknown> = {};
    let msg = '';
    // Anything live on the bill (a payment, an applied credit note, a reconciliation) freezes its dates and amounts.
    const settledOnIt = ((p.payments as { cancelled?: unknown }[]) || []).some((x) => !x.cancelled) || !!(await d.collection('credits').findOne({ docId: id, side: 'supplier' }));
    // The same supplier bill number twice is usually a bill entered twice: ask before accepting it.
    const dupCheck = async (ref: string, allow: boolean) => {
      if (!ref || allow) return;
      const other = await d.collection('purchases').findOne({ _id: { $ne: p._id }, supplierId: p.supplierId, status: { $ne: 'cancelled' }, billRef: { $regex: `^${ref.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, $options: 'i' } });
      if (other) throw new HttpError(409, `Bill ${ref} from this supplier is already recorded on ${other.ref}. Record it again anyway?`);
    };
    if (body.action === 'confirm') {
      if (p.status !== 'draft') throw new HttpError(409, 'Only requests for quotation can be confirmed.');
      if (!(p.lines || []).length) throw new HttpError(400, 'Add at least one line.');
      set.status = 'confirmed'; msg = 'Purchase order confirmed.';
    } else if (body.action === 'bill') {
      if (p.status !== 'confirmed') throw new HttpError(409, 'Confirm the order before recording the supplier’s bill.');
      if (docTotals(p.lines || []).total <= 0) throw new HttpError(400, 'The order has no amount to bill.');
      set.status = 'billed'; set.billRef = body.billRef || p.billRef || ''; set.billDate = body.billDate || p.billDate || todayISO();
      await dupCheck(String(set.billRef), body.allowDuplicate);
      const sup = await d.collection('contacts').findOne({ _id: oid(String(p.supplierId)) }, { projection: { paymentDays: 1 } });
      const days = typeof sup?.paymentDays === 'number' ? sup.paymentDays : (await getFinance()).supplierTerms;
      set.dueDate = body.dueDate || addDays(String(set.billDate), days);
      if (String(set.dueDate) < String(set.billDate)) throw new HttpError(400, 'The due date is before the bill date.');
      msg = `Supplier bill recorded${set.billRef ? `, ${set.billRef}` : ''}, due ${fmtDate(String(set.dueDate))}.`;
    } else if (body.action === 'editBill') {
      if (!['billed', 'paid'].includes(p.status)) throw new HttpError(409, 'Record the supplier’s bill first.');
      const changes: string[] = [];
      if (body.billRef !== String(p.billRef ?? '')) { await dupCheck(body.billRef, body.allowDuplicate); set.billRef = body.billRef; changes.push(`bill number ${p.billRef || '(none)'} → ${body.billRef || '(none)'}`); }
      const dates = body.billDate !== String(p.billDate ?? '') || body.dueDate !== String(p.dueDate ?? '') || body.notes !== String(p.notes ?? '');
      if (dates) {
        if (p.status !== 'billed' || settledOnIt) throw new HttpError(409, 'Something is already paid, credited or reconciled on this bill, so its dates and notes stay as they are. The bill number can still be corrected.');
        if (body.dueDate < body.billDate) throw new HttpError(400, 'The due date is before the bill date.');
        if (body.billDate !== String(p.billDate ?? '')) { set.billDate = body.billDate; changes.push(`bill date ${fmtDate(String(p.billDate))} → ${fmtDate(body.billDate)}`); }
        if (body.dueDate !== String(p.dueDate ?? '')) { set.dueDate = body.dueDate; changes.push(`due date ${p.dueDate ? fmtDate(String(p.dueDate)) : '(default)'} → ${fmtDate(body.dueDate)}`); }
        if (body.notes !== String(p.notes ?? '')) { set.notes = body.notes; changes.push('notes changed'); }
      }
      if (!changes.length) return getPurchase(id);
      msg = `Supplier bill corrected: ${changes.join('; ')}.`;
      await audit({ kind: 'finance', action: 'Supplier bill corrected', who: user.name, whoId: user.sub, target: String(p.ref), detail: changes.join('; ') });
    } else if (body.action === 'unbill') {
      if (p.status !== 'billed') throw new HttpError(409, 'Only a recorded, unpaid bill can go back to a purchase order.');
      if (settledOnIt) throw new HttpError(409, 'Something is already paid, credited or reconciled on this bill. Cancel that first.');
      set.status = 'confirmed';
      msg = `Bill ${p.billRef || ''} removed: back to purchase order, so its lines and amounts can be changed.`.replace('Bill  removed', 'Bill removed');
      await d.collection('purchases').updateOne({ _id: p._id }, { $unset: { dueDate: '' } });
      await audit({ kind: 'finance', action: 'Supplier bill removed (back to purchase order)', who: user.name, whoId: user.sub, target: String(p.ref), detail: p.billRef ? `Bill ${p.billRef}` : '' });
    } else if (body.action === 'cancel') {
      if (!['draft', 'confirmed'].includes(p.status)) throw new HttpError(409, 'Billed or paid orders can’t be cancelled.');
      set.status = 'cancelled'; msg = 'Cancelled.';
      if (p.bookingId) await d.collection('bookings').updateOne({ _id: oid(p.bookingId) }, { $unset: { 'lines.$[l].poId': '' } }, { arrayFilters: [{ 'l.poId': id }] });
    } else {
      if (p.status !== 'cancelled') throw new HttpError(409, 'Only cancelled orders can go back to a request for quotation.');
      set.status = 'draft'; msg = 'Reset to request for quotation.';
    }
    await d.collection('purchases').updateOne({ _id: oid(id) }, { $set: { ...set, updatedAt: new Date(), updatedBy: user.name } });
    await logActivity('purchase', id, user.name, msg);
    // What the supplier sees in their portal thread.
    const told: Record<string, string> = { confirm: 'Order sent to you.', bill: 'Your bill was recorded.', cancel: 'Order cancelled by us.' };
    if (told[body.action]) await addOrderMessage(id, 'system', '', told[body.action]);
    if (body.action === 'confirm') notifyOrder(id, 'sent');
    if (body.action === 'confirm') waNotify('po-sent', { contactId: String(p.supplierId), kind: 'po', id, model: 'purchase', recordId: id, by: user.name });
    if (body.action === 'cancel') notifyOrder(id, 'cancelled');
    return getPurchase(id);
  });
}
