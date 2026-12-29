/**
 * Sub-agent commissions (phase 12.1). A booking line can carry the agency's commission (% of its selling price,
 * usually set by a commission rule in the agency's agreement). It is earned once the booking's invoice is paid in full,
 * and paid back to the agency monthly: a payout records the commissions paid and posts one expense for the books.
 */
import { ObjectId } from 'mongodb';
import { z } from 'zod';
import { db } from './db';
import { HttpError } from './api';
import { logActivity } from './activity';
import { r2, sell, type MarkupType } from './constants';
import { checkAccount, getFinance, getExpense, nextNumber } from './finance';
import { commissionOf } from './contracts';

export type CommissionRow = {
  contactId: string; contactName: string; bookingId: string; bookingRef: string; lineId: string; desc: string;
  base: number; pct: number; amount: number; status: 'pending' | 'earned' | 'paid'; earnedAt: string; invoiceNumber: string; payoutId: string; payoutRef: string;
};
export type Payout = {
  id: string; ref: string; contactId: string; contactName: string; date: string; upTo: string; total: number; accountId: string; reference: string;
  expenseId: string; expenseRef: string; by: string; items: { bookingId: string; bookingRef: string; lineId: string; desc: string; base: number; pct: number; amount: number; earnedAt: string }[];
};
const CAT = { id: 'commissions', name: 'Sub-agent commissions' };

/** Every commission on bookings that carry one (not cancelled; only agency and corporate bookings get one), with whether it is pending, earned or paid. */
export async function listCommissions(contactId = ''): Promise<CommissionRow[]> {
  const d = await db();
  const f: Record<string, unknown> = { status: { $ne: 'cancelled' }, 'lines.commissionPct': { $gt: 0 } };
  if (contactId) f.contactId = contactId;
  const bs = await d.collection('bookings').find(f, { projection: { ref: 1, contactId: 1, lines: 1 } }).limit(5000).toArray();
  if (!bs.length) return [];
  const ids = bs.map((b) => String(b._id));
  const invs = await d.collection('invoices').find({ bookingId: { $in: ids }, status: { $ne: 'draft' } }, { projection: { bookingId: 1, number: 1, status: 1, payments: 1 } }).toArray();
  const cids = [...new Set(bs.map((b) => String(b.contactId)))].filter((x) => ObjectId.isValid(x));
  const names = new Map((await d.collection('contacts').find({ _id: { $in: cids.map((x) => new ObjectId(x)) } }, { projection: { name: 1 } }).toArray()).map((c) => [String(c._id), String(c.name ?? '')]));
  const paidOut = await d.collection('commissionPayouts').find({ 'items.bookingId': { $in: ids } }, { projection: { ref: 1, items: 1 } }).toArray();
  const out: CommissionRow[] = [];
  for (const b of bs) {
    const iv = invs.filter((i) => i.bookingId === String(b._id));
    const paid = iv.length > 0 && iv.every((i) => i.status === 'paid');
    const pays = iv.flatMap((i) => ((i.payments as { date: string; cancelled?: unknown }[]) ?? []).filter((p) => !p.cancelled).map((p) => p.date)).sort();
    for (const l of (b.lines as { id: string; desc: string; cost: number; markup: number; markupType?: MarkupType; commissionPct?: number }[]) ?? []) {
      if (!l.commissionPct) continue;
      const po = paidOut.find((p) => ((p.items as { bookingId: string; lineId: string }[]) ?? []).some((it) => it.bookingId === String(b._id) && it.lineId === l.id));
      const base = r2(sell(l));
      out.push({
        contactId: String(b.contactId), contactName: names.get(String(b.contactId)) ?? '', bookingId: String(b._id), bookingRef: String(b.ref), lineId: l.id,
        desc: String(l.desc ?? '').split('\n')[0].slice(0, 120), base, pct: l.commissionPct, amount: commissionOf(base, l.commissionPct),
        status: po ? 'paid' : paid ? 'earned' : 'pending', earnedAt: paid ? (pays.at(-1) ?? '') : '',
        invoiceNumber: iv.map((i) => String(i.number ?? '')).filter(Boolean).join(', '), payoutId: po ? String(po._id) : '', payoutRef: po ? String(po.ref) : '',
      });
    }
  }
  return out;
}
export async function listPayouts(contactId = ''): Promise<Payout[]> {
  const f = contactId ? { contactId } : {};
  return (await (await db()).collection('commissionPayouts').find(f).sort({ _id: -1 }).limit(500).toArray()).map((p) => { const { _id, ...r } = p; return { ...(r as unknown as Payout), id: String(_id) }; });
}

const paySchema = z.object({
  contactId: z.string().min(1).max(40), upTo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Choose the date commissions are paid up to.'),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Choose the payment date.'), accountId: z.string().min(1, 'Choose the account it is paid from.').max(40),
  reference: z.string().trim().max(80).default(''),
});
/**
 * Pays an agency every commission earned up to a date and not paid yet: records the payout and posts one expense
 * (category “Sub-agent commissions”, added to Settings if missing) from the chosen account.
 */
export async function payCommissions(raw: unknown, by: string) {
  const x = paySchema.parse(raw);
  if (x.date > new Date().toISOString().slice(0, 10)) throw new HttpError(400, 'The payment date can’t be in the future.');
  await checkAccount(x.accountId);
  const rows = (await listCommissions(x.contactId)).filter((r) => r.status === 'earned' && r.earnedAt <= x.upTo);
  if (!rows.length) throw new HttpError(409, 'Nothing earned and unpaid up to that date for this account.');
  const total = r2(rows.reduce((s, r) => s + r.amount, 0));
  const d = await db();
  const fin = await getFinance();
  if (!fin.categories.some((c) => c.id === CAT.id)) await d.collection<{ _id: string }>('settings').updateOne({ _id: 'finance' }, { $set: { categories: [...fin.categories, CAT] } }, { upsert: true });
  const ref = `CP-${String(await nextNumber('commissionPayout')).padStart(4, '0')}`;
  const expRef = `EX-${String(await nextNumber('expense')).padStart(4, '0')}`;
  const name = rows[0].contactName;
  const exp = await d.collection('expenses').insertOne({
    date: x.date, description: `Commissions paid to ${name} (${ref})`, categoryId: CAT.id, amount: total, vat: 0, paidFrom: x.accountId, supplierId: '', reference: x.reference || ref,
    notes: rows.map((r) => `${r.bookingRef}: ${r.desc} · ${r.pct}% of ${r.base} = ${r.amount}`).join('\n'), status: 'posted', docs: [], ref: expRef,
    createdAt: new Date(), createdBy: by, postedAt: new Date(), postedBy: by, commissionPayout: ref,
  });
  const ins = await d.collection('commissionPayouts').insertOne({
    ref, contactId: x.contactId, contactName: name, date: x.date, upTo: x.upTo, total, accountId: x.accountId, reference: x.reference,
    expenseId: String(exp.insertedId), expenseRef: expRef, by, createdAt: new Date(),
    items: rows.map((r) => ({ bookingId: r.bookingId, bookingRef: r.bookingRef, lineId: r.lineId, desc: r.desc, base: r.base, pct: r.pct, amount: r.amount, earnedAt: r.earnedAt })),
  });
  await logActivity('expense', String(exp.insertedId), by, `Commission payout ${ref} to ${name}.`);
  await logActivity('contact', x.contactId, by, `Commissions paid: ${ref}, ${rows.length} service${rows.length === 1 ? '' : 's'}, ${total}.`);
  return { id: String(ins.insertedId), ref, total, expense: await getExpense(String(exp.insertedId)) };
}
/** Undoes a payout (a mistake): the commissions go back to earned and its expense is deleted. */
export async function cancelPayout(id: string, by: string) {
  const d = await db();
  if (!ObjectId.isValid(id)) throw new HttpError(404, 'Payout not found.');
  const p = await d.collection('commissionPayouts').findOne({ _id: new ObjectId(id) });
  if (!p) throw new HttpError(404, 'Payout not found.');
  if (p.expenseId && ObjectId.isValid(String(p.expenseId))) await d.collection('expenses').deleteOne({ _id: new ObjectId(String(p.expenseId)) });
  await d.collection('commissionPayouts').deleteOne({ _id: p._id });
  await logActivity('contact', String(p.contactId), by, `Commission payout ${p.ref} cancelled; its expense ${p.expenseRef} deleted.`);
}
/** For the portal: what the agency has waiting and what was paid. */
export async function portalCommissions(contactId: string) {
  const rows = await listCommissions(contactId);
  const sum = (s: CommissionRow['status']) => r2(rows.filter((r) => r.status === s).reduce((a, r) => a + r.amount, 0));
  return { pending: sum('pending'), earned: sum('earned'), paid: sum('paid'), rows: rows.filter((r) => r.status !== 'paid').slice(0, 50) };
}

/** Commissions are for agencies and companies only: a B2C booking never keeps one. */
export async function stripB2C(data: { contactId: string; lines: { commissionPct?: number }[] }) {
  const c = ObjectId.isValid(data.contactId) ? await (await db()).collection('contacts').findOne({ _id: new ObjectId(data.contactId) }, { projection: { type: 1 } }) : null;
  if (!c || !['agency', 'corporate'].includes(String(c.type))) for (const l of data.lines) delete l.commissionPct;
}
