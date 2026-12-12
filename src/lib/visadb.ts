import { ObjectId, type Document, type WithId } from 'mongodb';
import { db } from './db';
import { HttpError } from './api';
import { COUNTRIES, DEFAULT_GROUPS, countryName } from './countries';
import {
  EMPTY_REQ, decideDestination, describeCond, describePassport, describeResidence, groupMap, offersFor,
  type Destination, type Group, type LibraryReq, type ReqDef, type Rule, type VisaProduct, type Ctx, type RuleResult,
} from './visa';

/** Global Visa catalogue in the database: requirement library, destinations, products, eligibility rules, country groups. */
export const C = { reqs: 'visaReqs', dests: 'visaDests', products: 'visaProducts', rules: 'visaRules', groups: 'countryGroups' } as const;
export type VisaSettings = { blocked: string[]; gridPassports: string[]; defaultResidence: string; retentionDays: number; seeded?: boolean };

const out = <T>(d: WithId<Document>): T => { const { _id, ...rest } = d; return { id: String(_id), ...rest } as T; };
export const oidOf = (id: string) => { if (!ObjectId.isValid(id)) throw new HttpError(404, 'Record not found.'); return new ObjectId(id); };

const doc = (name: string, help: string, x: Partial<ReqDef> = {}): ReqDef => ({ ...EMPTY_REQ, name, help, ...x });
const field = (name: string, kind: ReqDef['kind'], x: Partial<ReqDef> = {}): ReqDef => ({ ...EMPTY_REQ, name, kind, formats: [], ...x });
/** The starter library: edit or delete any of it; it is only added once, on first use. */
export const STARTER_LIBRARY: ReqDef[] = [
  doc('Passport copy', 'Colour scan of the photo page, all four corners visible.'),
  doc('Passport photo', 'Recent colour photo, white background, no glasses.', { formats: ['jpg', 'png'], maxMb: 5 }),
  doc('Previous visas', 'Copies of previous visas for this or other countries, if any.', { maxFiles: 5 }),
  doc('Residency permit', 'Both sides of the residence card or permit.', { maxFiles: 2 }),
  doc('Bank statement (3 months)', 'Stamped by the bank, last 3 months.', { formats: ['pdf'], maxFiles: 3 }),
  doc('Bank statement (6 months)', 'Stamped by the bank, last 6 months.', { formats: ['pdf'], maxFiles: 6 }),
  doc('Employment letter', 'On company letterhead: position, salary, start date and approved leave.', { formats: ['pdf'] }),
  doc('Trade licence', 'For self-employed travellers and business owners.', { formats: ['pdf', 'jpg'] }),
  doc('Hotel booking', 'Confirmed reservation for the whole stay.', { scope: 'request' }),
  doc('Flight booking', 'Return or onward flight reservation.', { scope: 'request' }),
  doc('Invitation letter', 'From the host or company in the destination country.', { scope: 'request' }),
  doc('Travel insurance', 'Policy covering the whole stay.'),
  doc('Sponsor documents', 'ID and financial documents of the person paying for the trip.', { maxFiles: 5 }),
  doc('Birth certificate', 'Usually required for travellers under 18.'),
  doc('Parents’ consent letter', 'Signed by both parents, with copies of their IDs.', { maxFiles: 3 }),
  field('Given name', 'text', { profileField: 'givenName' }),
  field('Family name', 'text', { profileField: 'familyName' }),
  field('Date of birth', 'date', { profileField: 'bornOn' }),
  field('Passport number', 'text', { profileField: 'passportNumber', min: '5', max: '12' }),
  field('Passport expiry date', 'date', { profileField: 'passportExpiry' }),
  field('Mother’s full name', 'text'),
  field('Father’s full name', 'text'),
  field('Occupation', 'text'),
  field('Marital status', 'choice', { options: ['Single', 'Married', 'Divorced', 'Widowed'] }),
  field('Home address', 'text'),
  field('Phone', 'text', { profileField: 'phone' }),
  field('Email', 'text', { profileField: 'email' }),
  field('Visited this country before?', 'yesno'),
];

/* ---------- settings and first-use seed ---------- */
export async function visaSettings(): Promise<VisaSettings> {
  const s = await (await db()).collection<{ _id: string } & VisaSettings>('settings').findOne({ _id: 'visa' });
  return { blocked: s?.blocked ?? [], gridPassports: s?.gridPassports ?? [], defaultResidence: s?.defaultResidence ?? 'LB', retentionDays: s?.retentionDays ?? 90, seeded: s?.seeded };
}
export async function saveVisaSettings(x: Partial<VisaSettings>) {
  await (await db()).collection<{ _id: string }>('settings').updateOne({ _id: 'visa' }, { $set: x }, { upsert: true });
}
let seeding: Promise<void> | null = null;
/** Adds the starter groups and library once. The claim on the settings record makes it run once, even with parallel requests. */
export function ensureVisaSeed() {
  seeding ??= seed().catch((e) => { seeding = null; throw e; });
  return seeding;
}
async function seed() {
  const col = (await db()).collection<{ _id: string; seeded?: boolean }>('settings');
  try { await col.updateOne({ _id: 'visa' }, { $setOnInsert: { blocked: [], gridPassports: [], defaultResidence: 'LB' } }, { upsert: true }); } catch { /* created by a parallel request */ }
  const claim = await col.updateOne({ _id: 'visa', seeded: { $ne: true } }, { $set: { seeded: true } });
  if (!claim.modifiedCount) return;
  const d = await db();
  if (!(await d.collection(C.groups).countDocuments())) await d.collection(C.groups).insertMany(DEFAULT_GROUPS.map((g) => ({ ...g, createdAt: new Date() })));
  if (!(await d.collection(C.reqs).countDocuments())) await d.collection(C.reqs).insertMany(STARTER_LIBRARY.map((r) => ({ ...r, createdAt: new Date() })));
}

/* ---------- reading ---------- */
export async function listGroups(): Promise<Group[]> {
  await ensureVisaSeed();
  return (await (await db()).collection(C.groups).find({}).sort({ name: 1 }).toArray()).map((g) => out<Group>(g));
}
export async function listLibrary(): Promise<LibraryReq[]> {
  await ensureVisaSeed();
  const d = await db();
  const [reqs, prods, rules] = await Promise.all([
    d.collection(C.reqs).find({}).sort({ name: 1 }).toArray(),
    d.collection(C.products).find({}, { projection: { reqs: 1 } }).toArray(),
    d.collection(C.rules).find({}, { projection: { over: 1 } }).toArray(),
  ]);
  const used = new Map<string, number>();
  for (const p of prods) for (const r of (p.reqs as { reqId: string }[]) ?? []) if (r.reqId) used.set(r.reqId, (used.get(r.reqId) ?? 0) + 1);
  for (const r of rules) for (const id of (r.over?.addReqs as string[]) ?? []) used.set(id, (used.get(id) ?? 0) + 1);
  return reqs.map((r) => ({ ...out<LibraryReq>(r), used: used.get(String(r._id)) ?? 0 }));
}
export type DestRow = Destination & { products: number; rules: number; types: string[] };
export async function listDests(): Promise<DestRow[]> {
  await ensureVisaSeed();
  const d = await db();
  const [dests, prods, rules] = await Promise.all([
    d.collection(C.dests).find({}).sort({ name: 1 }).toArray(),
    d.collection(C.products).find({}, { projection: { destId: 1, type: 1, active: 1 } }).toArray(),
    d.collection(C.rules).find({}, { projection: { destId: 1 } }).toArray(),
  ]);
  return dests.map((x) => {
    const id = String(x._id), ps = prods.filter((p) => p.destId === id);
    return { ...out<Destination>(x), noRule: (x.noRule as Destination['noRule']) ?? 'hide', products: ps.length, rules: rules.filter((r) => r.destId === id).length, types: [...new Set(ps.filter((p) => p.active).map((p) => String(p.type)))] };
  });
}
export async function getDest(id: string): Promise<Destination> {
  const x = await (await db()).collection(C.dests).findOne({ _id: oidOf(id) });
  if (!x) throw new HttpError(404, 'Destination not found.');
  return { ...out<Destination>(x), noRule: (x.noRule as Destination['noRule']) ?? 'hide' };
}
const productDefaults = { purposes: [], closures: [], agencies: { mode: 'all', ids: [] }, reqs: [], conditions: [], checklist: [], childPrice: null, childAge: 12, minLeadDays: 0, priceB2C: null, childPriceB2C: null, applyName: '', applyUrl: '', applyVia: 'auto' };
export async function listProducts(destId?: string): Promise<VisaProduct[]> {
  return (await (await db()).collection(C.products).find(destId ? { destId } : {}).sort({ name: 1 }).toArray()).map((p) => ({ ...productDefaults, ...out<VisaProduct>(p) }));
}
export async function getProduct(id: string): Promise<VisaProduct> {
  const p = await (await db()).collection(C.products).findOne({ _id: oidOf(id) });
  if (!p) throw new HttpError(404, 'Visa product not found.');
  return { ...productDefaults, ...out<VisaProduct>(p) };
}
export async function listRules(destId?: string): Promise<Rule[]> {
  return (await (await db()).collection(C.rules).find(destId ? { destId } : {}).sort({ createdAt: 1 }).toArray()).map((r) => out<Rule>(r));
}

/* ---------- checks before deleting ---------- */
export async function assertGroupUnused(id: string) {
  const d = await db();
  const n = await d.collection(C.rules).countDocuments({ $or: [{ 'passport.groups': id }, { 'residence.groups': id }, { 'cond.values': `g:${id}` }] });
  if (n) throw new HttpError(409, `This group is used by ${n} rule${n === 1 ? '' : 's'}. Change those rules first.`);
}
export async function assertReqUnused(id: string) {
  const d = await db();
  const n = (await d.collection(C.products).countDocuments({ 'reqs.reqId': id })) + (await d.collection(C.rules).countDocuments({ 'over.addReqs': id }));
  if (n) throw new HttpError(409, `This requirement is used by ${n} visa product${n === 1 ? '' : 's'} or rule${n === 1 ? '' : 's'}. Remove it there first.`);
}

/* ---------- the matrix and the tester ---------- */
export type Cell = { result: RuleResult | 'none'; types: string[]; depends: boolean; ruleId: string; productIds: string[] };
export type Matrix = { residence: string; passports: string[]; dests: { id: string; name: string; country: string }[]; cells: Record<string, Record<string, Cell>> };
async function engineData() {
  const [dests, products, rules, groups, s] = await Promise.all([listDests(), listProducts(), listRules(), listGroups(), visaSettings()]);
  return { dests: dests.filter((x) => x.active), products, rules, groups, s, gm: groupMap(groups) };
}
/** Passports down, destinations across, for one residence ('same' = living in their own country). */
export async function buildMatrix(residence: string): Promise<Matrix> {
  const { dests, products, rules, groups, s, gm } = await engineData();
  const rows = new Set<string>(s.gridPassports);
  for (const r of rules) if (r.passport.mode === 'list') { r.passport.countries.forEach((c) => rows.add(c)); r.passport.groups.forEach((g) => gm.get(g)?.forEach((c) => rows.add(c))); }
  if (residence !== 'same') rows.add(residence);
  const passports = [...rows].sort((a, b) => countryName(a).localeCompare(countryName(b)));
  const cells: Matrix['cells'] = {};
  for (const p of passports) {
    cells[p] = {};
    for (const dst of dests) {
      if (s.blocked.includes(p)) { cells[p][dst.id] = { result: 'none', types: [], depends: false, ruleId: '', productIds: [] }; continue; }
      const o = decideDestination(rules.filter((r) => r.destId === dst.id), { passport: p, residence: residence === 'same' ? p : residence }, gm);
      const offers = offersFor(o, products.filter((x) => x.destId === dst.id));
      cells[p][dst.id] = { result: o.result, types: [...new Set(offers.map((x) => x.product.type))], depends: o.depends, ruleId: o.rule?.id ?? '', productIds: offers.map((x) => x.product.id) };
    }
  }
  void groups;
  return { residence, passports, dests: dests.map((x) => ({ id: x.id, name: x.name, country: x.country })), cells };
}
export type TestRow = {
  destId: string; dest: string; result: RuleResult | 'none'; shown: boolean; why: string; questions: string[]; depends: boolean;
  offers: { id: string; name: string; type: string; price: number; procMin: number; procMax: number; unavailable: string }[];
};
export async function testEligibility(ctx: Ctx, opt: { agencyId?: string; travelDate?: string }): Promise<{ blocked: boolean; rows: TestRow[] }> {
  const { dests, products, rules, groups, s, gm } = await engineData();
  if (s.blocked.includes(ctx.passport)) return { blocked: true, rows: [] };
  const rows = dests.map((dst): TestRow => {
    const o = decideDestination(rules.filter((r) => r.destId === dst.id), ctx, gm);
    const offers = offersFor(o, products.filter((x) => x.destId === dst.id), { ...opt, purpose: ctx.purpose });
    const r = o.rule;
    const why = r ? [describePassport(r.passport, groups), describeResidence(r.residence, groups), describeCond(r.cond, groups)].filter(Boolean).join(' · ') : 'No rule matches';
    const shown = o.result !== 'none' && o.result !== 'notOffered' ? (o.result !== 'offered' || offers.some((x) => !x.unavailable)) : dst.noRule === 'contact' && o.result === 'none';
    return {
      destId: dst.id, dest: dst.name, result: o.result, shown, why, depends: o.depends, questions: o.questions,
      offers: offers.map((x) => ({ id: x.product.id, name: x.product.name, type: x.product.type, price: x.price, procMin: x.procMin, procMax: x.procMax, unavailable: x.unavailable })),
    };
  });
  return { blocked: false, rows: rows.sort((a, b) => Number(b.shown) - Number(a.shown) || a.dest.localeCompare(b.dest)) };
}
export const allCountryCodes = () => COUNTRIES.map(([c]) => c);
