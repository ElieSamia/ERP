import { randomUUID } from 'crypto';
import { ObjectId, type Document, type WithId } from 'mongodb';
import { db } from './db';
import { HttpError } from './api';
import { logActivity } from './activity';
import { nextNumber } from './finance';
import { docTotals, fmtDate, money, r2 } from './constants';
import type { Payment } from './types';

/**
 * Reconciling an agency that both buys from us and sells to us: open invoices (what they owe us) are matched
 * against open supplier bills (what we owe them). Both sides keep their own documents and entries; each matched
 * document gets a "reconciled" line in its payments, and one entry moves the matched amount from Payable (401)
 * to Receivable (411). Only the difference is then paid or collected. Cancelling reverses it.
 */
/** An open document. total and balance are in USD; an invoice in another currency also carries its own amounts and rate. */
export type OpenDoc = { id: string; ref: string; date: string; due: string; total: number; balance: number; currency: string; rate: number; balanceCur: number };
export type Recon = {
  id: string; number: string; partnerId: string; date: string; amount: number; notes: string;
  invoices: { docId: string; ref: string; amount: number; currency?: string; amountCur?: number }[]; bills: { docId: string; ref: string; amount: number }[];
  cancelled?: { at: string; by: string; reason: string }; createdBy: string; createdAt: string;
};
const toRecon = (d: WithId<Document>): Recon => ({
  id: String(d._id), number: d.number, partnerId: d.partnerId, date: d.date, amount: d.amount, notes: d.notes ?? '', invoices: d.invoices ?? [], bills: d.bills ?? [],
  ...(d.cancelled ? { cancelled: d.cancelled } : {}), createdBy: d.createdBy ?? '', createdAt: d.createdAt instanceof Date ? d.createdAt.toISOString() : '',
});
export async function getRecon(id: string) {
  const d = ObjectId.isValid(id) ? await (await db()).collection('recons').findOne({ _id: new ObjectId(id) }) : null;
  return d ? toRecon(d) : null;
}

/** Both sides for one agency, in USD: open invoices, open bills, totals, net, and past reconciliations. */
export async function bothSides(partnerId: string) {
  const d = await db();
  const invs = await d.collection('invoices').find({ contactId: partnerId, status: 'posted' }).sort({ date: 1 }).toArray();
  const bills = await d.collection('purchases').find({ supplierId: partnerId, status: 'billed' }).sort({ billDate: 1 }).toArray();
  // Invoices in another currency count at their own rate (units per USD), the rate they were booked at.
  const invoices: OpenDoc[] = invs.map((i) => { const rate = Number(i.rate) || 1, cur = String(i.currency || 'USD'), balCur = docTotals(i.lines || [], i.payments || []).balance;
    return { id: String(i._id), ref: String(i.number), date: String(i.date), due: String(i.dueDate ?? ''), total: r2(docTotals(i.lines || []).total / rate), balance: r2(balCur / rate), currency: cur, rate, balanceCur: balCur }; }).filter((x) => x.balanceCur > 0.004);
  const billsOpen: OpenDoc[] = bills.map((p) => { const bal = docTotals(p.lines || [], p.payments || []).balance;
    return { id: String(p._id), ref: String(p.billRef || p.ref), date: String(p.billDate || p.orderDate || ''), due: String(p.dueDate ?? ''), total: docTotals(p.lines || []).total, balance: bal, currency: 'USD', rate: 1, balanceCur: bal }; }).filter((x) => x.balance > 0.004);
  const theyOwe = r2(invoices.reduce((s, x) => s + x.balance, 0));
  const weOwe = r2(billsOpen.reduce((s, x) => s + x.balance, 0));
  const recons = (await d.collection('recons').find({ partnerId }).sort({ createdAt: -1 }).limit(50).toArray()).map(toRecon);
  const otherCurrency = 0;
  return { invoices, bills: billsOpen, theyOwe, weOwe, net: r2(theyOwe - weOwe), recons, otherCurrency };
}

/** Matches the chosen invoices and bills (oldest first) for the smaller of the two totals, or a lower amount. */
export async function reconcile(partnerId: string, input: { date: string; invoiceIds: string[]; billIds: string[]; amount?: number; notes: string }, by: string) {
  const d = await db();
  const c = ObjectId.isValid(partnerId) ? await d.collection('contacts').findOne({ _id: new ObjectId(partnerId) }) : null;
  if (!c || !(c.type === 'agency' && c.alsoSupplier === true)) throw new HttpError(400, 'Reconciliation is for agencies marked “also a supplier”.');
  const side = await bothSides(partnerId);
  const inv = side.invoices.filter((x) => input.invoiceIds.includes(x.id));
  const bil = side.bills.filter((x) => input.billIds.includes(x.id));
  if (!inv.length || !bil.length) throw new HttpError(400, 'Choose at least one open invoice and one open bill.');
  const max = r2(Math.min(inv.reduce((s, x) => s + x.balance, 0), bil.reduce((s, x) => s + x.balance, 0)));
  const amount = r2(input.amount && input.amount > 0 ? input.amount : max);
  if (amount > max + 0.004) throw new HttpError(400, `Up to ${money(max)} can be reconciled with these documents.`);
  const latest = [...inv, ...bil].map((x) => x.date).sort().at(-1) ?? '';
  if (input.date < latest) throw new HttpError(400, 'The reconciliation can’t be dated before the documents it settles.');
  // Spread in USD, oldest first. On an invoice in another currency, the settled part is converted back at its rate;
  // settling it in full takes exactly what is left in its currency, so no rounding remainder stays open.
  const spread = (docs: OpenDoc[]) => { let left = amount; return docs.map((x) => { const a = r2(Math.min(left, x.balance)); left = r2(left - a);
    const cur = a >= x.balance - 0.004 ? x.balanceCur : r2(a * x.rate);
    return { docId: x.id, ref: x.ref, amount: a, ...(x.currency !== 'USD' ? { currency: x.currency, amountCur: cur } : {}) }; }).filter((x) => x.amount > 0); };
  const invoices = spread(inv), bills = spread(bil);
  const number = `REC-${String(await nextNumber('recon')).padStart(4, '0')}`;
  const ins = await d.collection('recons').insertOne({ number, partnerId, date: input.date, amount, notes: input.notes, invoices, bills, createdBy: by, createdAt: new Date() });
  const reconId = String(ins.insertedId);
  const line = (a: number): Payment => ({ id: randomUUID(), ref: number, date: input.date, amount: a, method: 'recon', accountId: '', by, reconId } as Payment);
  for (const x of invoices) { await d.collection('invoices').updateOne({ _id: new ObjectId(x.docId) }, { $push: { payments: line(x.amountCur ?? x.amount) } } as never); await settle('invoices', x.docId, 'posted'); await logActivity('invoice', x.docId, by, `${money(x.amount)} settled by reconciliation ${number} with ${c.name}’s bills.`); }
  for (const x of bills) { await d.collection('purchases').updateOne({ _id: new ObjectId(x.docId) }, { $push: { payments: line(x.amount) } } as never); await settle('purchases', x.docId, 'billed'); await logActivity('purchase', x.docId, by, `${money(x.amount)} settled by reconciliation ${number} against ${c.name}’s invoices.`); }
  await logActivity('contact', partnerId, by, `Reconciliation ${number}: ${money(amount)} of invoices matched against bills.`);
  return getRecon(reconId);
}
async function settle(col: 'invoices' | 'purchases', id: string, unpaid: string) {
  const d = (await db()).collection(col);
  const x = await d.findOne({ _id: new ObjectId(id) });
  if (!x) return;
  const bal = docTotals(x.lines || [], x.payments || []).balance;
  await d.updateOne({ _id: x._id }, { $set: { status: bal <= 0.004 ? 'paid' : unpaid } });
}

/** Cancels a reconciliation: its lines on the documents are marked cancelled and the entry is reversed. */
export async function cancelRecon(id: string, reason: string, by: string) {
  const d = await db();
  const r = await getRecon(id);
  if (!r) throw new HttpError(404, 'Reconciliation not found.');
  if (r.cancelled) throw new HttpError(409, 'This reconciliation is already cancelled.');
  const cancelled = { at: new Date().toISOString().slice(0, 10), by, reason };
  await d.collection('recons').updateOne({ _id: new ObjectId(id) }, { $set: { cancelled } });
  for (const [col, list, unpaid] of [['invoices', r.invoices, 'posted'], ['purchases', r.bills, 'billed']] as const) {
    for (const x of list) {
      await d.collection(col).updateOne({ _id: new ObjectId(x.docId) }, { $set: { 'payments.$[p].cancelled': cancelled } }, { arrayFilters: [{ 'p.reconId': id }] });
      await settle(col, x.docId, unpaid);
    }
  }
  await logActivity('contact', r.partnerId, by, `Reconciliation ${r.number} cancelled: ${reason}.`);
  return getRecon(id);
}
export const reconLabel = (r: Recon) => `${r.number}, ${fmtDate(r.date)}`;
