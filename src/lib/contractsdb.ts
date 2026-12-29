/**
 * Contracts (phase 12), server side: price tiers, agency agreements, provider contracts, copy-and-renew, Excel.
 * A contract only suggests prices and deadlines: booking lines keep their own copy and stay editable.
 */
import { randomUUID } from 'crypto';
import { ObjectId } from 'mongodb';
import { z } from 'zod';
import { db } from './db';
import { HttpError, oid } from './api';
import { logActivity } from './activity';
import { r2 } from './constants';
import {
  EMPTY_AGREEMENT, EMPTY_PRICE, addDays, statusNow,
  type Agreement, type Contract, type RateLine, type SeasonPrice, type Terms, type Tier,
} from './contracts';

const SERVICE = z.enum(['flight', 'hotel', 'transfer', 'visa', 'package', 'insurance', 'other']);
const date = z.union([z.literal(''), z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a valid date.')]).default('');
const money = z.coerce.number().min(0, 'Amounts can’t be negative.').max(10_000_000);
const optMoney = z.union([z.null(), z.literal('').transform(() => null), money]).default(null);
const nowISO = () => new Date().toISOString();
const id = () => randomUUID().slice(0, 12);

/* ---------- tiers ---------- */
const tierMarkup = z.object({ markup: money, markupType: z.enum(['percent', 'amount']).default('percent') })
  .refine((m) => m.markupType === 'amount' || m.markup <= 1000, 'A percentage markup can’t be above 1000%.');
const tierSchema = z.object({
  id: z.string().max(40).default(''), name: z.string().trim().min(1, 'Give the tier a name.').max(60),
  markups: z.record(z.enum(['flight', 'hotel', 'transfer', 'visa', 'package', 'insurance', 'other', 'all']), tierMarkup).default({}),
});
export async function listTiers(): Promise<Tier[]> {
  const s = await (await db()).collection<{ _id: string; tiers?: Tier[] }>('settings').findOne({ _id: 'tiers' });
  return s?.tiers ?? [];
}
export async function saveTiers(raw: unknown, by: string) {
  const tiers = z.array(tierSchema).max(20, 'Up to 20 tiers.').parse(raw).map((t) => ({ ...t, id: t.id || id() }));
  const names = tiers.map((t) => t.name.toLowerCase());
  if (new Set(names).size !== names.length) throw new HttpError(400, 'Two tiers have the same name.');
  const old = await listTiers();
  const gone = old.filter((o) => !tiers.some((t) => t.id === o.id));
  if (gone.length) {
    const used = await (await db()).collection('agreements').countDocuments({ tierId: { $in: gone.map((g) => g.id) } });
    if (used) throw new HttpError(409, `${gone.map((g) => g.name).join(', ')}: still set on ${used} agreement${used === 1 ? '' : 's'}. Move those agencies to another tier first.`);
  }
  await (await db()).collection<{ _id: string }>('settings').updateOne({ _id: 'tiers' }, { $set: { tiers, updatedAt: new Date(), updatedBy: by } }, { upsert: true });
  return tiers;
}

/* ---------- agency agreements ---------- */
const ruleSchema = z.object({
  id: z.string().max(40).default(''), productId: z.string().max(40).default(''), productName: z.string().max(200).default(''),
  supplierId: z.string().max(40).default(''), supplierName: z.string().max(200).default(''),
  type: z.union([z.literal(''), SERVICE]).default(''), model: z.enum(['markup', 'commission']).default('markup'),
  markup: money, markupType: z.enum(['percent', 'amount']).default('percent'), note: z.string().max(300).default(''),
}).refine((r) => r.productId || r.supplierId || r.type, 'Each rule needs a product, a supplier or a service type.')
  .refine((r) => r.model !== 'commission' || r.markup <= 100, 'A commission can’t be above 100%.')
  .refine((r) => r.model === 'commission' || r.markupType === 'amount' || r.markup <= 1000, 'A percentage markup can’t be above 1000%.');
const agreementSchema = z.object({
  tierId: z.string().max(40).default(''), rules: z.array(ruleSchema).max(100).default([]),
  paymentDays: z.union([z.null(), z.literal('').transform(() => null), z.coerce.number().int().min(0).max(365)]).default(null),
  depositPct: z.union([z.null(), z.literal('').transform(() => null), z.coerce.number().min(0).max(100)]).default(null),
  validFrom: date, validTo: date, notes: z.string().max(4000).default(''),
}).refine((a) => !a.validFrom || !a.validTo || a.validTo >= a.validFrom, 'The agreement ends before it starts.');

export async function getAgreement(contactId: string): Promise<Agreement> {
  const a = await (await db()).collection('agreements').findOne({ contactId });
  if (!a) return { contactId, ...EMPTY_AGREEMENT };
  const { _id, ...rest } = a;
  void _id;
  const rules = ((rest.rules as Partial<Agreement['rules'][number]>[]) ?? []).map((r) => ({ ...r, supplierId: r.supplierId ?? '', supplierName: r.supplierName ?? '', model: r.model ?? 'markup' }) as Agreement['rules'][number]);
  return { ...EMPTY_AGREEMENT, ...(rest as unknown as Agreement), rules, contactId, docs: ((rest.docs as Agreement['docs']) ?? []).map(({ ...d }) => { delete (d as { pathname?: string }).pathname; return d; }) };
}
export async function saveAgreement(contactId: string, raw: unknown, by: string) {
  const c = await (await db()).collection('contacts').findOne({ _id: oid(contactId) }, { projection: { name: 1, type: 1 } });
  if (!c) throw new HttpError(404, 'Contact not found.');
  if (!['agency', 'corporate'].includes(String(c.type))) throw new HttpError(400, 'Agreements are for agencies and corporate accounts.');
  const x = agreementSchema.parse(raw);
  if (x.tierId && !(await listTiers()).some((t) => t.id === x.tierId)) throw new HttpError(400, 'That tier no longer exists.');
  const rules = x.rules.map((r) => ({ ...r, id: r.id || id(), productName: r.productId ? r.productName : '', supplierName: r.supplierId && !r.productId ? r.supplierName : '', supplierId: r.productId ? '' : r.supplierId, markupType: r.model === 'commission' ? 'percent' as const : r.markupType }));
  const sids = rules.map((r) => r.supplierId).filter((s) => ObjectId.isValid(s));
  if (sids.length) {
    const found = await (await db()).collection('contacts').find({ _id: { $in: sids.map((s) => new ObjectId(s)) } }, { projection: { name: 1, type: 1, alsoSupplier: 1 } }).toArray();
    for (const r of rules) if (r.supplierId) { const s = found.find((f) => String(f._id) === r.supplierId); if (!s || !(s.type === 'supplier' || s.alsoSupplier)) throw new HttpError(400, 'A rule names a supplier that isn’t one of your suppliers.'); r.supplierName = String(s.name); }
  }
  const pids = rules.map((r) => r.productId).filter((p) => ObjectId.isValid(p));
  if (pids.length) {
    const found = await (await db()).collection('products').find({ _id: { $in: pids.map((p) => new ObjectId(p)) } }, { projection: { name: 1 } }).toArray();
    for (const r of rules) if (r.productId) { const p = found.find((f) => String(f._id) === r.productId); if (!p) throw new HttpError(400, 'A rule names a product that no longer exists.'); r.productName = String(p.name); }
  }
  const prev = await getAgreement(contactId);
  await (await db()).collection('agreements').updateOne({ contactId }, { $set: { ...x, rules, contactId, updatedAt: nowISO(), updatedBy: by }, $inc: { version: 1 } }, { upsert: true });
  await logActivity('contact', contactId, by, `Agreement saved${x.tierId ? ` (tier ${(await listTiers()).find((t) => t.id === x.tierId)?.name})` : ''}, version ${prev.version + 1}.`);
  return getAgreement(contactId);
}
/** What the booking form needs to price a client's services (no costs or internal notes). */
export async function termsFor(contactId: string): Promise<Terms> {
  if (!ObjectId.isValid(contactId)) return { tierName: '', tier: null, rules: [] };
  const a = await getAgreement(contactId);
  const today = new Date().toISOString().slice(0, 10);
  if ((a.validFrom && today < a.validFrom) || (a.validTo && today > a.validTo)) return { tierName: '', tier: null, rules: [] };
  const tier = (await listTiers()).find((t) => t.id === a.tierId) ?? null;
  return { tierName: tier?.name ?? '', tier, rules: a.rules };
}
/** The agency's own view in the portal: its tier, payment terms and credit, in plain words. */
export async function portalTerms(contactId: string) {
  const a = await getAgreement(contactId);
  const c = ObjectId.isValid(contactId) ? await (await db()).collection('contacts').findOne({ _id: new ObjectId(contactId) }, { projection: { creditLimit: 1 } }) : null;
  const tier = (await listTiers()).find((t) => t.id === a.tierId);
  return { tier: tier?.name ?? '', paymentDays: a.paymentDays, depositPct: a.depositPct, validTo: a.validTo, creditLimit: Number(c?.creditLimit ?? 0), hasAgreement: a.version > 0 };
}

/* ---------- provider contracts ---------- */
const price = z.object({ sgl: optMoney, dbl: optMoney, tpl: optMoney, adult: optMoney, child: optMoney, unit: optMoney });
const lineSchema = z.object({
  id: z.string().max(40).default(''), type: SERVICE.default('hotel'), name: z.string().trim().min(1, 'Each rate line needs a name (room type, vehicle, tour…).').max(200),
  meal: z.string().max(10).default(''), per: z.enum(['room-night', 'person-night', 'unit-night', 'person', 'unit']).default('room-night'),
  minNights: z.coerce.number().int().min(0).max(60).default(0),
  prices: z.record(z.string(), price).default({}),
  supplements: z.array(z.object({
    id: z.string().max(40).default(''), name: z.string().trim().min(1, 'Each supplement needs a name.').max(120), amount: z.coerce.number().min(-1_000_000).max(1_000_000),
    per: z.enum(['night', 'stay', 'person', 'person-night']).default('stay'), mandatory: z.boolean().default(false), from: date, to: date,
  })).max(50).default([]),
  notes: z.string().max(1000).default(''),
});
export const contractSchema = z.object({
  name: z.string().trim().max(200).default(''),
  providerId: z.string().max(40).default(''), providerRef: z.string().trim().max(100).default(''), destination: z.string().trim().max(200).default(''),
  currency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/, 'Use a 3-letter currency code (USD, EUR…).').default('USD'),
  fxRate: z.coerce.number().positive('The exchange rate must be above 0.').max(1_000_000).default(1),
  travelFrom: date, travelTo: date, bookFrom: date, bookTo: date, markets: z.string().max(300).default(''),
  basis: z.enum(['net', 'gross']).default('net'), commissionPct: z.coerce.number().min(0).max(100).default(0), taxesNote: z.string().max(500).default(''),
  seasons: z.array(z.object({ id: z.string().max(40).default(''), name: z.string().trim().min(1, 'Each season needs a name.').max(60), from: date, to: date })).max(60).default([]),
  blackouts: z.array(z.object({ from: date, to: date, note: z.string().max(200).default('') })).max(60).default([]),
  childBands: z.array(z.object({ from: z.coerce.number().min(0).max(17), to: z.coerce.number().min(0).max(17.99), pct: z.coerce.number().min(0).max(100) })).max(10).default([]),
  freeCancelDays: z.union([z.null(), z.literal('').transform(() => null), z.coerce.number().int().min(0).max(365)]).default(null),
  cancelText: z.string().max(2000).default(''),
  depositPct: z.coerce.number().min(0).max(100).default(0),
  balanceDays: z.union([z.null(), z.literal('').transform(() => null), z.coerce.number().int().min(0).max(365)]).default(null),
  creditDays: z.union([z.null(), z.literal('').transform(() => null), z.coerce.number().int().min(0).max(365)]).default(null),
  lines: z.array(lineSchema).max(300, 'Up to 300 rate lines per contract.').default([]),
  status: z.enum(['draft', 'active', 'suspended', 'expired']).default('draft'),
  notes: z.string().max(8000).default(''),
}).superRefine((c, ctx) => {
  const bad = (m: string) => ctx.addIssue({ code: 'custom', message: m });
  if (!c.name) bad('Give the contract a name.');
  if (!c.providerId) bad('Choose the provider.');
  if (c.travelFrom && c.travelTo && c.travelTo < c.travelFrom) bad('The travel window ends before it starts.');
  if (c.bookFrom && c.bookTo && c.bookTo < c.bookFrom) bad('The booking window ends before it starts.');
  for (const s of c.seasons) {
    if (!s.from || !s.to) bad(`Season “${s.name}”: set both dates.`);
    else if (s.to < s.from) bad(`Season “${s.name}” ends before it starts.`);
  }
  const ss = [...c.seasons].filter((s) => s.from && s.to).sort((a, b) => a.from.localeCompare(b.from));
  for (let i = 1; i < ss.length; i++) if (ss.at(i)!.from <= ss.at(i - 1)!.to) bad(`Seasons “${ss.at(i - 1)!.name}” and “${ss.at(i)!.name}” overlap.`);
  for (const b of c.childBands) if (b.to < b.from) bad('A child age band ends before it starts.');
  if (c.balanceDays != null && c.creditDays != null) bad('Payment: choose either days before arrival or credit days after, not both.');
  if (c.status === 'active' && !c.seasons.length) bad('Add at least one season before making the contract active.');
});

const VERS = 'contracts';
const toContract = (d: Record<string, unknown>): Contract => {
  const { _id, ...r } = d;
  return { ...(r as unknown as Contract), id: String(_id), docs: ((r.docs as Contract['docs']) ?? []).map((x) => { const y = { ...x }; delete (y as { pathname?: string }).pathname; return y; }) };
};
async function nextRef() {
  const r = await (await db()).collection<{ _id: string; seq: number }>('counters').findOneAndUpdate({ _id: 'contract' }, { $inc: { seq: 1 } }, { upsert: true, returnDocument: 'after' });
  return `CT-${String(r?.seq ?? 1).padStart(4, '0')}`;
}
async function providerName(providerId: string) {
  const p = await (await db()).collection('contacts').findOne({ _id: oid(providerId) }, { projection: { name: 1, type: 1, alsoSupplier: 1 } });
  if (!p || !(p.type === 'supplier' || p.alsoSupplier)) throw new HttpError(400, 'Choose the provider among your suppliers.');
  return String(p.name);
}
/** Ids for new seasons, lines and supplements; prices kept only for seasons that exist. */
function normalise(x: z.infer<typeof contractSchema>) {
  const seasons = x.seasons.map((s) => ({ ...s, id: s.id || id() }));
  const sids = new Set(seasons.map((s) => s.id));
  const lines: RateLine[] = x.lines.map((l) => ({
    ...l, id: l.id || id(), supplements: l.supplements.map((s) => ({ ...s, id: s.id || id() })),
    prices: Object.fromEntries(Object.entries(l.prices).filter(([k]) => sids.has(k)).map(([k, v]) => [k, { ...EMPTY_PRICE, ...v } as SeasonPrice])),
  }));
  return { ...x, seasons, lines };
}

export async function listContracts(q: { status?: string; providerId?: string; q?: string } = {}) {
  const f: Record<string, unknown> = {};
  if (q.providerId) f.providerId = q.providerId;
  const rows = (await (await db()).collection(VERS).find(f, { projection: { lines: 0, notes: 0 } }).sort({ updatedAt: -1 }).limit(1000).toArray()).map((d) => toContract(d as Record<string, unknown>));
  const needle = (q.q ?? '').toLowerCase();
  return rows.filter((c) => (!q.status || statusNow(c) === q.status) && (!needle || [c.ref, c.name, c.providerName, c.destination].some((v) => String(v ?? '').toLowerCase().includes(needle))));
}
export async function getContract(cid: string) {
  const d = await (await db()).collection(VERS).findOne({ _id: oid(cid) });
  if (!d) throw new HttpError(404, 'Contract not found.');
  return toContract(d as Record<string, unknown>);
}
export async function createContract(raw: unknown, by: string) {
  const x = normalise(contractSchema.parse(raw));
  const doc = { ...x, providerName: await providerName(x.providerId), ref: await nextRef(), version: 1, previousId: '', docs: [], createdAt: nowISO(), updatedAt: nowISO(), updatedBy: by };
  const ins = await (await db()).collection(VERS).insertOne(doc);
  await logActivity('contract', String(ins.insertedId), by, `Contract ${doc.ref} created.`);
  return getContract(String(ins.insertedId));
}
export async function updateContract(cid: string, raw: unknown, by: string) {
  const old = await getContract(cid);
  const x = normalise(contractSchema.parse(raw));
  const set = { ...x, providerName: x.providerId === old.providerId ? old.providerName : await providerName(x.providerId), updatedAt: nowISO(), updatedBy: by };
  await (await db()).collection(VERS).updateOne({ _id: oid(cid) }, { $set: set });
  const what = old.status !== x.status ? `status ${old.status} → ${x.status}` : 'saved';
  await logActivity('contract', cid, by, `Contract ${what}. Bookings already priced keep their own prices.`);
  return getContract(cid);
}
export async function usedBy(cid: string) {
  const bs = await (await db()).collection('bookings').find({ 'lines.contract.id': cid }, { projection: { ref: 1, status: 1, contactId: 1, departDate: 1 } }).sort({ _id: -1 }).limit(200).toArray();
  const ids = [...new Set(bs.map((b) => String(b.contactId)))].filter((x) => ObjectId.isValid(x));
  const names = new Map((await (await db()).collection('contacts').find({ _id: { $in: ids.map((x) => new ObjectId(x)) } }, { projection: { name: 1 } }).toArray()).map((c) => [String(c._id), String(c.name ?? '')]));
  return bs.map((b) => ({ id: String(b._id), ref: String(b.ref), status: String(b.status), contactName: names.get(String(b.contactId)) ?? '', departDate: String(b.departDate ?? '') }));
}
export async function deleteContract(cid: string, by: string) {
  const c = await getContract(cid);
  if ((await usedBy(cid)).length) throw new HttpError(409, 'Bookings were priced from this contract: suspend it or let it expire instead.');
  const raw = await (await db()).collection(VERS).findOne({ _id: oid(cid) });
  const { delFiles } = await import('./filestore');
  await delFiles((((raw?.docs as { pathname?: string }[]) ?? []).map((d) => d.pathname ?? '')).filter(Boolean));
  await (await db()).collection(VERS).deleteOne({ _id: oid(cid) });
  await logActivity('contract', cid, by, `Contract ${c.ref} deleted.`);
}

/**
 * Copy and renew: next season's contract as a draft, its dates moved by whole years and its prices changed by a
 * percentage (rounded to cents). The old one stays as it is, with its bookings.
 */
export async function copyContract(cid: string, raw: unknown, by: string) {
  const o = z.object({ years: z.coerce.number().int().min(0).max(5).default(1), pct: z.coerce.number().min(-90).max(500).default(0), name: z.string().trim().max(200).default('') }).parse(raw);
  const c = await getContract(cid);
  const shift = (d: string) => {
    if (!d || !o.years) return d;
    const y = Number(d.slice(0, 4)) + o.years, md = d.slice(5);
    return md === '02-29' && !((y % 4 === 0 && y % 100 !== 0) || y % 400 === 0) ? `${y}-02-28` : `${y}-${md}`;
  };
  const f = 1 + o.pct / 100;
  const pr = (v: number | null) => (v == null ? null : r2(v * f));
  const seasons = c.seasons.map((s) => ({ ...s, id: id(), from: shift(s.from), to: shift(s.to) }));
  const map = new Map(c.seasons.map((s, i) => [s.id, seasons.at(i)!.id]));
  const lines = c.lines.map((l) => ({
    ...l, id: id(),
    prices: Object.fromEntries(Object.entries(l.prices).filter(([k]) => map.has(k)).map(([k, p]) => [map.get(k)!, { sgl: pr(p.sgl), dbl: pr(p.dbl), tpl: pr(p.tpl), adult: pr(p.adult), child: pr(p.child), unit: pr(p.unit) }])),
    supplements: l.supplements.map((s) => ({ ...s, id: id(), amount: r2(s.amount * f), from: shift(s.from), to: shift(s.to) })),
  }));
  const doc = {
    ...c, id: undefined, docs: [], ref: await nextRef(), name: o.name || (o.years ? c.name.replace(/\b(20\d\d)\b/g, (y) => String(Number(y) + o.years)) : `${c.name} (copy)`),
    travelFrom: shift(c.travelFrom), travelTo: shift(c.travelTo), bookFrom: shift(c.bookFrom), bookTo: shift(c.bookTo),
    blackouts: c.blackouts.map((b) => ({ ...b, from: shift(b.from), to: shift(b.to) })), seasons, lines,
    status: 'draft', version: (c.version || 1) + 1, previousId: c.id, createdAt: nowISO(), updatedAt: nowISO(), updatedBy: by,
  };
  delete (doc as { id?: string }).id;
  const ins = await (await db()).collection(VERS).insertOne(doc);
  await logActivity('contract', String(ins.insertedId), by, `Copied from ${c.ref}${o.years ? `, dates + ${o.years} year${o.years === 1 ? '' : 's'}` : ''}${o.pct ? `, prices ${o.pct > 0 ? '+' : ''}${o.pct}%` : ''}.`);
  await logActivity('contract', c.id, by, `Copied to ${doc.ref}.`);
  return getContract(String(ins.insertedId));
}

/* ---------- documents (the signed PDF, amendments) ---------- */
export async function addContractDoc(model: 'contracts' | 'agreements', key: string, form: FormData, by: string) {
  const file = form.get('file');
  if (!(file instanceof File) || !file.size) throw new HttpError(400, 'Choose a file.');
  if (!['application/pdf', 'image/jpeg', 'image/png', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'].includes(file.type)) throw new HttpError(415, 'Upload a PDF, image, Word or Excel file.');
  if (file.size > 4 * 1024 * 1024) throw new HttpError(413, 'The file is over 4 MB.');
  const { putFile } = await import('./filestore');
  const pathname = await putFile(`${model}/${key}/${file.name.replace(/[^\w.\-]+/g, '_').slice(-80)}`, file);
  const doc = { id: id(), name: file.name.slice(0, 160), size: file.size, type: file.type, at: nowISO(), by, pathname };
  const filter = model === 'contracts' ? { _id: oid(key) } : { contactId: key };
  const r = await (await db()).collection(model).updateOne(filter as never, { $push: { docs: doc } } as never, model === 'agreements' ? { upsert: true } : {});
  if (!r.matchedCount && !r.upsertedCount) throw new HttpError(404, 'Record not found.');
  await logActivity(model === 'contracts' ? 'contract' : 'contact', key, by, `Document added: ${file.name}.`);
}
export async function contractDoc(model: 'contracts' | 'agreements', key: string, docId: string) {
  const filter = model === 'contracts' ? { _id: oid(key) } : { contactId: key };
  const r = await (await db()).collection(model).findOne(filter as never);
  const d = ((r?.docs as { id: string; name: string; type: string; pathname?: string }[]) ?? []).find((x) => x.id === docId);
  if (!d?.pathname) throw new HttpError(404, 'File not found.');
  return d as { id: string; name: string; type: string; pathname: string };
}
export async function removeContractDoc(model: 'contracts' | 'agreements', key: string, docId: string, by: string) {
  const d = await contractDoc(model, key, docId);
  const { delFiles } = await import('./filestore');
  await delFiles([d.pathname]);
  const filter = model === 'contracts' ? { _id: oid(key) } : { contactId: key };
  await (await db()).collection(model).updateOne(filter as never, { $pull: { docs: { id: docId } } } as never);
  await logActivity(model === 'contracts' ? 'contract' : 'contact', key, by, `Document removed: ${d.name}.`);
}

/* ---------- Excel: seasons, rates, supplements, child bands ---------- */
const RATE_COLS = ['Line', 'Type', 'Meal', 'Priced per', 'Min nights', 'Season', 'SGL', 'DBL', 'TPL', 'Adult', 'Child', 'Unit'];
export async function exportContract(cid: string) {
  const c = await getContract(cid);
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  const sheet = (name: string, cols: string[], rows: unknown[][]) => {
    const ws = wb.addWorksheet(name);
    ws.addRow(cols).font = { bold: true };
    for (const r of rows) ws.addRow(r);
    ws.columns.forEach((col) => { col.width = 16; });
  };
  sheet('Seasons', ['Season', 'From', 'To'], c.seasons.map((s) => [s.name, s.from, s.to]));
  sheet('Rates', RATE_COLS, c.lines.flatMap((l) => c.seasons.map((s) => { const p = l.prices[s.id] ?? EMPTY_PRICE; return [l.name, l.type, l.meal, l.per, l.minNights || '', s.name, p.sgl ?? '', p.dbl ?? '', p.tpl ?? '', p.adult ?? '', p.child ?? '', p.unit ?? '']; })));
  sheet('Supplements', ['Line', 'Supplement', 'Amount', 'Per', 'Mandatory', 'From', 'To'], c.lines.flatMap((l) => l.supplements.map((s) => [l.name, s.name, s.amount, s.per, s.mandatory ? 'yes' : 'no', s.from, s.to])));
  sheet('Children', ['From age', 'To age', '% of adult'], c.childBands.map((b) => [b.from, b.to, b.pct]));
  return { buf: Buffer.from(await wb.xlsx.writeBuffer()), name: `${c.ref} ${c.name}`.replace(/[^\w\- ]+/g, '').slice(0, 80) + '.xlsx' };
}
/**
 * Replaces a contract's seasons, rate lines, supplements and child bands from a workbook in the export's layout.
 * Lines are matched by name, type and meal, so their ids (and anything that points at them) survive a re-import.
 */
export async function importContract(cid: string, form: FormData, by: string) {
  const c = await getContract(cid);
  const file = form.get('file');
  if (!(file instanceof File) || !file.size) throw new HttpError(400, 'Choose an Excel file.');
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  try { await wb.xlsx.load(Buffer.from(await file.arrayBuffer()) as never); } catch { throw new HttpError(400, 'This isn’t a readable Excel (.xlsx) file.'); }
  const read = (name: string) => {
    const ws = wb.worksheets.find((w) => w.name.trim().toLowerCase() === name);
    if (!ws) return [] as Record<string, string>[];
    const head = (ws.getRow(1).values as unknown[]).slice(1).map((v) => String(v ?? '').trim().toLowerCase());
    const out: Record<string, string>[] = [];
    ws.eachRow((row, n) => {
      if (n === 1) return;
      const vals = (row.values as unknown[]).slice(1);
      const rec: Record<string, string> = {};
      head.forEach((h, i) => {
        const v = vals.at(i);
        rec[h] = v instanceof Date ? v.toISOString().slice(0, 10) : v && typeof v === 'object' && 'result' in (v as object) ? String((v as { result: unknown }).result ?? '') : String(v ?? '').trim();
      });
      if (Object.values(rec).some((v) => v)) out.push(rec);
    });
    return out;
  };
  const problems: string[] = [];
  const num = (v: string) => (v === '' ? null : Number(v));
  const seasonsIn = read('seasons');
  if (!seasonsIn.length) throw new HttpError(400, 'The workbook needs a Seasons sheet with at least one season.');
  const seasons = seasonsIn.map((s) => ({ id: c.seasons.find((o) => o.name.toLowerCase() === s.season.toLowerCase() && o.from === s.from)?.id || id(), name: s.season, from: s.from, to: s.to }));
  const byName = (n: string) => seasons.filter((s) => s.name.toLowerCase() === n.toLowerCase());
  const lines: RateLine[] = [];
  read('rates').forEach((r, i) => {
    const key = (x: { name: string; type: string; meal: string }) => `${x.name.toLowerCase()}|${x.type}|${x.meal}`;
    const rk = { name: r.line, type: (r.type || 'hotel').toLowerCase(), meal: (r.meal || '').toUpperCase() };
    if (!rk.name) { problems.push(`Rates, row ${i + 2}: no line name.`); return; }
    let l = lines.find((x) => key(x) === key(rk));
    if (!l) {
      const old = c.lines.find((x) => key(x) === key(rk));
      l = { id: old?.id ?? id(), type: rk.type as RateLine['type'], name: rk.name, meal: rk.meal, per: (r['priced per'] || 'room-night') as RateLine['per'], minNights: Number(r['min nights'] || 0), prices: {}, supplements: [], notes: old?.notes ?? '' };
      lines.push(l);
    }
    const ss = byName(r.season);
    if (!ss.length) { problems.push(`Rates, row ${i + 2}: season “${r.season}” isn’t on the Seasons sheet.`); return; }
    for (const s of ss) l.prices[s.id] = { sgl: num(r.sgl), dbl: num(r.dbl), tpl: num(r.tpl), adult: num(r.adult), child: num(r.child), unit: num(r.unit) };
  });
  read('supplements').forEach((s, i) => {
    const l = lines.find((x) => x.name.toLowerCase() === s.line.toLowerCase());
    if (!l) { problems.push(`Supplements, row ${i + 2}: line “${s.line}” isn’t on the Rates sheet.`); return; }
    l.supplements.push({ id: id(), name: s.supplement, amount: Number(s.amount || 0), per: (s.per || 'stay') as 'stay', mandatory: /^(yes|y|true|1)$/i.test(s.mandatory), from: s.from, to: s.to });
  });
  const childBands = read('children').map((b) => ({ from: Number(b['from age']), to: Number(b['to age']), pct: Number(b['% of adult']) }));
  if (problems.length) throw Object.assign(new HttpError(400, `Nothing imported: ${problems.slice(0, 5).join(' ')}${problems.length > 5 ? ` …and ${problems.length - 5} more.` : ''}`), { extra: { problems } });
  const updated = await updateContract(cid, { ...c, seasons, lines, childBands }, by);
  await logActivity('contract', cid, by, `Rates imported from Excel: ${seasons.length} seasons, ${lines.length} rate lines.`);
  return updated;
}

/** Every active contract line covering a service type, provider or destination, for the rate checker. */
export async function contractsFor(q: { type?: string; providerId?: string; text?: string }) {
  const f: Record<string, unknown> = { status: 'active' };
  if (q.providerId) f.providerId = q.providerId;
  const all = (await (await db()).collection(VERS).find(f).toArray()).map((d) => toContract(d as Record<string, unknown>)).filter((c) => statusNow(c) === 'active');
  const needle = (q.text ?? '').trim().toLowerCase();
  return all.filter((c) => !needle || [c.name, c.destination, c.providerName, ...c.lines.map((l) => l.name)].some((v) => v.toLowerCase().includes(needle)))
    .map((c) => ({ ...c, lines: c.lines.filter((l) => !q.type || l.type === q.type) })).filter((c) => c.lines.length);
}
export const dayAfter = (d: string) => addDays(d, 1);

/** The viewer's rights on the Contracts pages. */
export async function contractViewer() {
  const { getSession } = await import('./auth');
  const { accessFor, can } = await import('./roles');
  const me = await getSession();
  const a = me ? await accessFor(me.sub, me.role) : null;
  return { readOnly: !a || !can(a, 'contracts', 'edit'), costs: !!a?.costs };
}
