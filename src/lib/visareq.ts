import { randomUUID } from 'crypto';
import { after } from 'next/server';
import { z } from 'zod';
import { ObjectId, type Document, type WithId } from 'mongodb';
import { db } from './db';
import { HttpError } from './api';
import { logActivity } from './activity';
import { countryName, isCountry } from './countries';
import { money, visaPerms, type Perms } from './constants';
import { delFiles, fileResponse, putFile } from './filestore';
import { getDest, getProduct, listGroups, listLibrary, listRules, visaSettings, C } from './visadb';
import {
  MAX_UPLOAD_MB, MIME, PURPOSES, VR_STATES, answerMap, answerOf, decideDestination, effectiveReqs, evaluateForm, fieldError, groupMap, productBlock, travellerCtx, travellerName,
  EDITABLE, EMPTY_EMBASSY, VISA_FILE, MSG_FILE, RECEIPT, reviewKey, fmtD, overOf, viaOf, type VStep, type FormItem, type LibraryReq, type ProductReq, type Rule, type VDoc, type VPriceLine, type VTraveller, type VisaProduct, type VisaRequest,
} from './visa';

/** Visa requests: drafts built by an agency (portal) or by our team for an agency, the agency's optional approval, and submission. */
export const VR = 'visaRequests';
const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : String(v ?? ''));
const today = () => new Date().toISOString().slice(0, 10);
type Stored = VDoc & { pathname?: string };

export function toVR(r: WithId<Document>): VisaRequest {
  return {
    id: String(r._id), ref: String(r.ref), contactId: String(r.contactId), contactName: String(r.contactName ?? ''), contactType: String(r.contactType ?? 'agency'),
    leadId: String(r.leadId ?? ''), leadRef: String(r.leadRef ?? ''), source: r.source === 'staff' ? 'staff' : 'portal',
    createdById: String(r.createdById ?? ''), createdBy: String(r.createdBy ?? ''), passport: String(r.passport), residence: String(r.residence), holds: (r.holds as string[] | null) ?? null,
    purpose: String(r.purpose ?? ''), destId: String(r.destId), destName: String(r.destName ?? ''), productId: String(r.productId), productName: String(r.productName ?? ''), productType: String(r.productType ?? ''),
    express: !!r.express, travelDate: String(r.travelDate ?? ''), returnDate: String(r.returnDate ?? ''), travellers: (r.travellers as VTraveller[]) ?? [], answers: (r.answers as Record<string, string>) ?? {},
    docs: ((r.docs as Stored[]) ?? []).map(({ pathname: _p, ...d }) => { void _p; return d; }), status: r.status, approval: r.approval ?? null, rejected: r.rejected ?? null,
    messages: ((r.messages as { at: unknown; by: string; side: 'customer' | 'staff' | 'system'; text: string; to?: string; files?: { id: string; name: string }[] }[]) ?? []).map((m) => ({ ...m, at: iso(m.at) })),
    price: r.price ?? null, createdAt: iso(r.createdAt), submittedAt: iso(r.submittedAt ?? ''),
    assignedId: String(r.assignedId ?? ''), assignedName: String(r.assignedName ?? ''), acceptedAt: iso(r.acceptedAt ?? ''), review: r.review ?? {},
    embassy: { ...EMPTY_EMBASSY, ...(r.embassy ?? {}) }, outcomes: r.outcomes ?? {}, steps: (r.steps as VStep[]) ?? [],
    notes: ((r.notes as { at: unknown; by: string; side: 'staff'; text: string }[]) ?? []).map((m) => ({ ...m, at: iso(m.at) })),
    bookingId: String(r.bookingId ?? ''), bookingRef: String(r.bookingRef ?? ''), invoiceId: String(r.invoiceId ?? ''), purchaseId: String(r.purchaseId ?? ''), purchaseRef: String(r.purchaseRef ?? ''), closedAt: iso(r.closedAt ?? ''), purgedAt: iso(r.purgedAt ?? ''),
  };
}
export async function getVR(id: string) {
  if (!ObjectId.isValid(id)) throw new HttpError(404, 'Visa request not found.');
  const r = await (await db()).collection(VR).findOne({ _id: new ObjectId(id) });
  if (!r) throw new HttpError(404, 'Visa request not found.');
  return r;
}
async function nextRef() {
  const r = await (await db()).collection<{ _id: string; seq: number }>('counters').findOneAndUpdate({ _id: 'visaRequest' }, { $inc: { seq: 1 } }, { upsert: true, returnDocument: 'after' });
  return `VIS-${String(r?.seq ?? 1).padStart(4, '0')}`;
}
export async function addVRMessage(id: string, side: 'customer' | 'staff' | 'system', by: string, text: string, to = '', files: { id: string; name: string }[] = []) {
  await (await db()).collection(VR).updateOne({ _id: new ObjectId(id) }, { $push: { messages: { at: new Date(), by, side, text, ...(to ? { to } : {}), ...(files.length ? { files } : {}) } } } as never);
}

/** What the agency sees: no internal steps, notes, booking or invoice links. */
export const forPortal = (r: VisaRequest): VisaRequest => ({
  ...r, steps: [], notes: [], bookingId: '', bookingRef: '', invoiceId: '', purchaseId: '', purchaseRef: '', assignedId: '', docs: r.docs.filter((d) => d.reqKey !== RECEIPT),
  embassy: { ...r.embassy, providerId: '', providerName: '', providerFee: null, providerInvoice: '', payRef: '' },
});

/* ---------- who may do what in the portal ---------- */
export type PortalWho = { userId: string; name: string; contactId: string; contactName: string; perms: Perms };
export const canSeeVR = (w: PortalWho, r: VisaRequest) => {
  const v = visaPerms(w.perms);
  return r.contactId === w.contactId && v.visas !== 'none' && (w.perms.scope === 'account' || v.approve === 'yes' || r.createdById === w.userId);
};
export const canEditVR = (w: PortalWho, r: VisaRequest) => canSeeVR(w, r) && visaPerms(w.perms).visas === 'create' && EDITABLE.includes(r.status);
export async function portalVisaList(w: PortalWho) {
  const v = visaPerms(w.perms);
  if (v.visas === 'none') return [];
  const f: Record<string, unknown> = { contactId: w.contactId };
  if (w.perms.scope === 'own' && v.approve !== 'yes') f.createdById = w.userId;
  return (await (await db()).collection(VR).find(f).sort({ createdAt: -1 }).limit(500).toArray()).map((x) => forPortal(toVR(x)));
}

/* ---------- the agency's approval setting ---------- */
export type ApprovalSetting = { on: boolean; above: number };
export async function getApproval(contactId: string): Promise<ApprovalSetting> {
  const c = await (await db()).collection('contacts').findOne({ _id: new ObjectId(contactId) }, { projection: { visaApproval: 1 } });
  return { on: !!c?.visaApproval?.on, above: Number(c?.visaApproval?.above) || 0 };
}
export const approvalSchema = z.object({ on: z.boolean(), above: z.coerce.number().min(0).max(1000000).default(0) });
/** Approvers: active portal users of the account whose role can approve visa requests. */
export async function approvers(contactId: string) {
  const { getRoles } = await import('./portal');
  const roles = await getRoles();
  const users = await (await db()).collection('portalUsers').find({ contactId, active: { $ne: false } }).toArray();
  return users.filter((u) => { const r = roles.find((x) => x.id === u.roleId && x.side === 'customer'); return r && visaPerms(r.perms).approve === 'yes'; });
}
export async function setApproval(contactId: string, s: ApprovalSetting, by: string) {
  const c = await (await db()).collection('contacts').findOne({ _id: new ObjectId(contactId) }, { projection: { type: 1, name: 1 } });
  if (!c) throw new HttpError(404, 'Account not found.');
  if (c.type !== 'agency' && c.type !== 'corporate') throw new HttpError(400, 'Visa approval applies to agency and corporate accounts.');
  if (s.on && !(await approvers(contactId)).length) throw new HttpError(409, 'No one on this account can approve visa requests yet. Give a portal user a role that approves visa requests first (Account admin does).');
  await (await db()).collection('contacts').updateOne({ _id: c._id }, { $set: { visaApproval: s } });
  await logActivity('contact', contactId, by, s.on ? `Visa requests now need approval by the agency${s.above ? ` above ${money(s.above)}` : ''}.` : 'Visa requests no longer need approval by the agency.');
  return s;
}

/* ---------- eligibility for a new request ---------- */
export const startSchema = z.object({
  passport: z.string().toUpperCase().refine(isCountry, 'Choose the passport.'), residence: z.string().toUpperCase().refine(isCountry, 'Choose the country of residence.'),
  purpose: z.enum(PURPOSES.map(([k]) => k) as [string, ...string[]]).default('tourism'),
  holds: z.array(z.string().toUpperCase().refine(isCountry)).nullable().default(null), age: z.coerce.number().min(0).max(120).nullable().default(null),
  travelDate: z.union([z.literal(''), z.string().regex(/^\d{4}-\d{2}-\d{2}$/)]).default(''),
  /** Optional: only this destination's visas. */ destId: z.string().max(40).default(''),
});
export async function eligible(contactId: string, x: z.infer<typeof startSchema>) {
  const { testEligibility } = await import('./visadb');
  const r = await testEligibility({ passport: x.passport, residence: x.residence, holds: x.holds, age: x.age, purpose: x.purpose }, { agencyId: contactId, travelDate: x.travelDate || undefined });
  const questions = [...new Set(r.rows.flatMap((row) => (row.depends ? row.questions : [])))];
  const c = await (await db()).collection('contacts').findOne({ _id: new ObjectId(contactId) }, { projection: { type: 1 } });
  if (c?.type === 'customer') for (const row of r.rows) for (const o of row.offers) { const p = await getProduct(o.id).catch(() => null); if (p?.priceB2C != null) o.price = p.priceB2C; }
  // One destination chosen: show it even when nothing is offered, with the reason.
  const rows = x.destId ? r.rows.filter((row) => row.destId === x.destId) : r.rows.filter((row) => row.shown);
  const dests = await Promise.all(rows.map(async (row) => {
    const d = await getDest(row.destId);
    const offers = row.offers.filter((o) => !o.unavailable), unavailable = row.offers.filter((o) => o.unavailable);
    const who = `${countryName(x.passport)} passports living in ${countryName(x.residence)}`;
    const message = row.shown ? '' : row.result === 'offered' ? (unavailable.length ? '' : `No visa is available for ${who} right now.`)
      : row.result === 'none' ? `We don’t have a visa set up for ${who} yet. Send us a message and we’ll advise.` : `We don’t offer a visa to ${row.dest} for ${who}. Send us a message if you need help.`;
    return { id: row.destId, name: row.dest, region: d.region, notes: d.notes, result: row.shown ? row.result : 'unavailable', message, offers: row.shown ? offers : [], unavailable };
  }));
  return { blocked: r.blocked, questions: x.destId ? [...new Set(rows.flatMap((row) => (row.depends ? row.questions : [])))] : questions, dests };
}

/* ---------- create, edit ---------- */
export const createSchema = startSchema.extend({ leadId: z.string().max(40).default(''), productId: z.string().min(1, 'Choose the visa.'), express: z.boolean().default(false), returnDate: z.union([z.literal(''), z.string().regex(/^\d{4}-\d{2}-\d{2}$/)]).default('') });
type Creator = { source: 'portal' | 'staff'; id: string; name: string };
export async function createVR(contactId: string, x: z.infer<typeof createSchema>, who: Creator) {
  const d = await db();
  const c = await d.collection('contacts').findOne({ _id: new ObjectId(contactId) }, { projection: { name: 1, type: 1 } });
  if (!c) throw new HttpError(404, 'Account not found.');
  let lead: WithId<Document> | null = null;
  if (x.leadId) {
    if (who.source !== 'staff' || !ObjectId.isValid(x.leadId)) throw new HttpError(400, 'Opportunity not found.');
    lead = await d.collection('leads').findOne({ _id: new ObjectId(x.leadId) });
    if (!lead) throw new HttpError(400, 'Opportunity not found.');
    if (String(lead.contactId) !== contactId) throw new HttpError(400, 'The opportunity belongs to another customer.');
    if (lead.visaRequestId && ObjectId.isValid(String(lead.visaRequestId))) {
      const prev = await d.collection(VR).findOne({ _id: new ObjectId(String(lead.visaRequestId)) }, { projection: { status: 1 } });
      if (prev && prev.status !== 'cancelled') throw new HttpError(409, `This opportunity already has visa request ${lead.visaRef}.`);
    }
  }
  const p = await getProduct(x.productId);
  const dest = await getDest(p.destId);
  const s = await visaSettings();
  if (s.blocked.includes(x.passport)) throw new HttpError(409, `We don’t process visas for ${countryName(x.passport)} passports.`);
  const o = decideDestination(await listRules(p.destId), { passport: x.passport, residence: x.residence, holds: x.holds, age: x.age, purpose: x.purpose }, groupMap(await listGroups()));
  const ok = o.result === 'offered' && o.rule && (!o.rule.productIds.length || o.rule.productIds.includes(p.id)) && p.active && dest.active;
  if (!ok) throw new HttpError(409, `${p.name} isn’t available for ${countryName(x.passport)} passports living in ${countryName(x.residence)}.`);
  const ref = await nextRef();
  const ins = await d.collection(VR).insertOne({
    ref, contactId, contactName: String(c.name), contactType: String(c.type), leadId: lead ? String(lead._id) : '', leadRef: lead ? String(lead.ref ?? '') : '', source: who.source, createdById: who.id, createdBy: who.name,
    passport: x.passport, residence: x.residence, holds: x.holds, purpose: x.purpose, destId: p.destId, destName: dest.name, productId: p.id, productName: p.name, productType: p.type,
    express: x.express && p.expressOn, travelDate: x.travelDate, returnDate: x.returnDate, travellers: [], answers: {}, docs: [], status: 'draft', approval: null, rejected: null,
    messages: [{ at: new Date(), by: '', side: 'system', text: who.source === 'staff' ? `Draft started by ${who.name} at our office.` : 'Draft started.' }], price: null, createdAt: new Date(),
  });
  await logActivity('visarequest', String(ins.insertedId), who.name, `Draft ${ref} started (${p.name})${lead ? ` from opportunity ${lead.ref ?? ''}` : ''}.`);
  if (lead) {
    await d.collection('leads').updateOne({ _id: lead._id }, { $set: { visaRequestId: String(ins.insertedId), visaRef: ref } });
    await logActivity('lead', String(lead._id), who.name, `Visa request ${ref} started: ${p.name} (${dest.name}).`);
  }
  return String(ins.insertedId);
}
const trav = z.object({
  id: z.string().min(1).max(40), givenName: z.string().trim().max(80).default(''), familyName: z.string().trim().max(80).default(''),
  bornOn: z.union([z.literal(''), z.string().regex(/^\d{4}-\d{2}-\d{2}$/)]).default(''), gender: z.union([z.literal(''), z.enum(['m', 'f'])]).default(''),
  passportNumber: z.string().trim().toUpperCase().max(20).default(''), passportExpiry: z.union([z.literal(''), z.string().regex(/^\d{4}-\d{2}-\d{2}$/)]).default(''),
  answers: z.record(z.string().max(60), z.string().max(2000)).default({}),
});
export const editSchema = z.object({
  travellers: z.array(trav).max(50), answers: z.record(z.string().max(60), z.string().max(2000)).default({}), express: z.boolean().default(false),
  travelDate: z.union([z.literal(''), z.string().regex(/^\d{4}-\d{2}-\d{2}$/)]).default(''), returnDate: z.union([z.literal(''), z.string().regex(/^\d{4}-\d{2}-\d{2}$/)]).default(''),
}).refine((x) => !x.returnDate || !x.travelDate || x.returnDate >= x.travelDate, { message: 'The return date is before the travel date.', path: ['returnDate'] });
export async function editVR(id: string, x: z.infer<typeof editSchema>, by: string) {
  const r = await getVR(id);
  if (!EDITABLE.includes(r.status)) throw new HttpError(409, 'Only a draft, or a request we asked information for, can be changed.');
  if (r.status === 'info') {
    // Answering our questions: same travellers, same options; the price and invoice stay as accepted.
    const before = ((r.travellers as VTraveller[]) ?? []).map((t) => t.id).sort().join();
    if (x.travellers.map((t) => t.id).sort().join() !== before) throw new HttpError(409, 'Travellers can’t be added or removed once the request is with us. Send us a message.');
    x.express = !!r.express; x.travelDate = String(r.travelDate ?? ''); x.returnDate = String(r.returnDate ?? '');
  }
  if (x.express) { const p = await getProduct(String(r.productId)).catch(() => null); if (!p?.expressOn) x.express = false; }
  const keep = new Set(x.travellers.map((t) => t.id));
  const gone = ((r.docs as Stored[]) ?? []).filter((d) => d.travellerId && !keep.has(d.travellerId));
  if (gone.length) await delFiles(gone.map((d) => d.pathname!).filter(Boolean));
  await (await db()).collection(VR).updateOne({ _id: r._id }, { $set: { ...x, updatedAt: new Date(), updatedBy: by }, $pull: { docs: { id: { $in: gone.map((d) => d.id) } } } } as never);
  return toVR(await getVR(id));
}

/* ---------- the full check: what's missing, and the price ---------- */
export type Check = { problems: string[]; price: { lines: VPriceLine[]; total: number }; forms: Record<string, FormItem[]>; requestItems: FormItem[]; reqsFor: Record<string, ProductReq[]>; baseReqs: ProductReq[] };
async function ruleFor(r: VisaRequest, p: VisaProduct, age: number | null): Promise<Rule | null> {
  const o = decideDestination(await listRules(p.destId), { passport: r.passport, residence: r.residence, holds: r.holds, age, purpose: r.purpose }, groupMap(await listGroups()));
  return o.result === 'offered' && o.rule && (!o.rule.productIds.length || o.rule.productIds.includes(p.id)) ? o.rule : null;
}
export async function checkVR(r: VisaRequest, lib?: Map<string, LibraryReq>): Promise<Check> {
  const libMap = lib ?? new Map((await listLibrary()).map((l) => [l.id, l]));
  const p = await getProduct(r.productId).catch(() => null);
  const problems: string[] = [];
  const lines: VPriceLine[] = [];
  const forms: Record<string, FormItem[]> = {};
  const reqsFor: Record<string, ProductReq[]> = {};
  if (!p) return { problems: ['This visa is no longer offered. Cancel the request and start a new one.'], price: { lines, total: 0 }, forms, requestItems: [], reqsFor, baseReqs: [] };
  if (!p.active) problems.push('This visa is switched off at the moment.');
  if (!r.travelDate) problems.push('Add the travel date.');
  if (!r.travellers.length) problems.push('Add at least one traveller.');
  const block = productBlock(p, { agencyId: r.contactId, travelDate: r.travelDate || undefined, today: today() });
  if (block) problems.push(block);
  const t0 = today();
  const reqItems = new Map<string, FormItem>();
  for (const t of r.travellers) {
    const who = travellerName(t);
    const ctx = travellerCtx(r, t, t0);
    const rule = await ruleFor(r, p, ctx.age ?? null);
    if (!rule) problems.push(`${who}: this visa isn’t available for this traveller (passport, residence or age).`);
    const reqs = effectiveReqs(p, rule ? overOf(rule, p.id) : null);
    reqsFor[t.id] = reqs;
    const first = evaluateForm(reqs, p.conditions, libMap, ctx, {});
    const res = evaluateForm(reqs, p.conditions, libMap, ctx, { ...answerMap(first.items, t, r) });
    forms[t.id] = res.items;
    for (const b of res.blocks) problems.push(`${who}: ${b}`);
    if (!t.givenName || !t.familyName) problems.push(`${who}: add the given and family names.`);
    if (!t.bornOn) problems.push(`${who}: add the date of birth.`);
    if (!t.passportNumber) problems.push(`${who}: add the passport number.`);
    if (!t.passportExpiry) problems.push(`${who}: add the passport expiry date.`);
    else if (r.travelDate) {
      const back = r.returnDate || new Date(Date.parse(r.travelDate) + (p.stayDays || 0) * 864e5).toISOString().slice(0, 10);
      const need = new Date(back + 'T00:00:00Z'); need.setUTCMonth(need.getUTCMonth() + (p.passportMonths || 0));
      if (t.passportExpiry < need.toISOString().slice(0, 10)) problems.push(`${who}: the passport must be valid until at least ${need.toISOString().slice(0, 10)} (${p.passportMonths} months after return).`);
    }
    for (const it of res.items.filter((i) => i.visible)) {
      if (it.def.scope === 'request') { const prev = reqItems.get(it.key); reqItems.set(it.key, prev ? { ...prev, required: prev.required || it.required } : it); continue; }
      if (it.def.kind === 'document') {
        if (it.required && !r.docs.some((d) => d.reqKey === it.key && d.travellerId === t.id)) problems.push(`${who}: upload ${it.label} (item ${it.n}).`);
      } else if (!(it.def.profileField && (it.def.profileField === 'nationality' || ['givenName', 'familyName', 'bornOn', 'passportNumber', 'passportExpiry'].includes(it.def.profileField)))) {
        const e = fieldError(it.def, answerOf(it, t, r), it.required);
        if (e) problems.push(`${who}: ${it.label} (item ${it.n}): ${e}`);
      }
    }
    const b2c = r.contactType === 'customer';
    const child = ctx.age != null && ctx.age < p.childAge && (b2c ? p.childPriceB2C != null || p.childPrice != null : p.childPrice != null);
    const ov = rule ? overOf(rule, p.id) : null;
    const agencyBase = child ? (ov?.childPrice ?? p.childPrice ?? p.price) : (ov?.price ?? p.price);
    const base = b2c ? (child && p.childPriceB2C != null ? p.childPriceB2C : !child && p.priceB2C != null ? p.priceB2C : child ? (p.childPrice ?? p.priceB2C ?? p.price) : agencyBase) : agencyBase;
    const express = r.express && p.expressOn ? p.expressFee : 0;
    lines.push({ travellerId: t.id, name: who, base, child, surcharge: res.surcharge, express, total: base + res.surcharge + express });
  }
  for (const it of reqItems.values()) {
    if (it.def.kind === 'document') { if (it.required && !r.docs.some((d) => d.reqKey === it.key && !d.travellerId)) problems.push(`Upload ${it.label} (item ${it.n}, once for the request).`); }
    else { const e = fieldError(it.def, r.answers[it.key] ?? '', it.required); if (e) problems.push(`${it.label} (item ${it.n}): ${e}`); }
  }
  const br = await ruleFor(r, p, null);
  const baseReqs = effectiveReqs(p, br ? overOf(br, p.id) : null);
  if (!r.travellers.length) for (const it of evaluateForm(baseReqs, p.conditions, libMap, travellerCtx(r, { id: '', givenName: '', familyName: '', bornOn: '', gender: '', passportNumber: '', passportExpiry: '', answers: {} }, t0), r.answers).items)
    if (it.def.scope === 'request' && it.visible) reqItems.set(it.key, it);
  return { problems: [...new Set(problems)], price: { lines, total: Math.round(lines.reduce((a, l) => a + l.total, 0) * 100) / 100 }, forms, requestItems: [...reqItems.values()], reqsFor, baseReqs };
}

/* ---------- files ---------- */
/** The document requirement a file is for, checked against the request's current form. */
async function docItem(r: VisaRequest, reqKey: string, travellerId: string) {
  if (travellerId && !r.travellers.some((t) => t.id === travellerId)) throw new HttpError(400, 'Save the traveller first, then upload their documents.');
  const chk = await checkVR(r);
  const items = travellerId ? chk.forms[travellerId] ?? [] : chk.requestItems;
  const it = items.find((i) => i.key === reqKey && i.def.kind === 'document');
  if (!it) throw new HttpError(400, 'This document isn’t asked for on this request.');
  if ((it.def.scope === 'request') !== !travellerId) throw new HttpError(400, it.def.scope === 'request' ? 'This document is uploaded once for the request.' : 'Upload this document for a traveller.');
  return it;
}
function checkFile(file: File, formats: string[], maxMb: number, what: string) {
  const ok = formats.flatMap((f) => MIME[f] ?? []);
  if (!ok.includes(file.type)) throw new HttpError(415, `${what}: upload ${formats.map((f) => f.toUpperCase()).join(', ')}.`);
  const limit = Math.min(maxMb || MAX_UPLOAD_MB, MAX_UPLOAD_MB);
  if (file.size > limit * 1024 * 1024) throw new HttpError(413, `${what}: the file is over ${limit} MB.`);
}
/** Stores one file and adds it to the request. */
export async function storeVRFile(id: string, file: File, x: { reqKey: string; travellerId: string; by: string; fromPortal?: boolean; kind?: string; amount?: number | null }) {
  const safe = file.name.replace(/[^\w.\-]+/g, '_').slice(-80) || 'file';
  const pathname = await putFile(`${VR}/${id}/${safe}`, file);
  const doc: Stored = {
    id: randomUUID(), reqKey: x.reqKey, travellerId: x.travellerId, name: file.name.slice(0, 160), size: file.size, type: file.type, at: new Date().toISOString(), by: x.by, pathname,
    ...(x.fromPortal ? { fromPortal: true } : {}), ...(x.kind ? { kind: x.kind, amount: x.amount ?? null } : {}),
  };
  await (await db()).collection(VR).updateOne({ _id: new ObjectId(id) }, { $push: { docs: doc } } as never);
  return doc;
}
export async function addVRDoc(id: string, form: FormData, by: string, fromPortal: boolean) {
  const r = toVR(await getVR(id));
  if (!EDITABLE.includes(r.status)) throw new HttpError(409, 'Files can be added while the request is a draft, or when we asked for information.');
  const file = form.get('file'), reqKey = String(form.get('reqKey') || ''), travellerId = String(form.get('travellerId') || '');
  if (!(file instanceof File) || !file.size) throw new HttpError(400, 'Choose a file.');
  const it = await docItem(r, reqKey, travellerId);
  checkFile(file, it.def.formats, it.def.maxMb, it.label);
  const have = r.docs.filter((d) => d.reqKey === reqKey && d.travellerId === travellerId).length;
  if (have >= (it.def.maxFiles || 1)) throw new HttpError(409, `${it.label}: up to ${it.def.maxFiles || 1} file${(it.def.maxFiles || 1) === 1 ? '' : 's'}. Remove one first.`);
  await storeVRFile(id, file, { reqKey, travellerId, by, fromPortal });
  return toVR(await getVR(id));
}
/**
 * Files sent with a message. Linked to a requirement ("item" = travellerId|reqKey), they replace that document
 * (the oldest first when it allows several), so the agency can answer “Needs fixing” straight from the messages.
 * Otherwise they stay on the message as attachments. The agency can link files only when we asked for information.
 */
export async function messageFiles(id: string, form: FormData, by: string, fromPortal: boolean) {
  const files = form.getAll('file').filter((f): f is File => f instanceof File && f.size > 0);
  if (!files.length) return [];
  if (files.length > 5) throw new HttpError(400, 'Up to 5 files per message.');
  const raw = await getVR(id);
  const r = toVR(raw);
  const item = String(form.get('item') || '');
  const out: { id: string; name: string }[] = [];
  if (item) {
    const [travellerId, reqKey] = item.split('|');
    if (fromPortal ? r.status !== 'info' : ['done', 'cancelled'].includes(r.status)) throw new HttpError(409, fromPortal ? 'Files can replace a document only when our visa team asked for information.' : 'This request is closed.');
    const it = await docItem(r, reqKey, travellerId);
    for (const f of files) checkFile(f, it.def.formats, it.def.maxMb, it.label);
    const max = it.def.maxFiles || 1;
    if (files.length > max) throw new HttpError(400, `${it.label}: up to ${max} file${max === 1 ? '' : 's'}.`);
    const have = ((raw.docs as Stored[]) ?? []).filter((d) => d.reqKey === reqKey && d.travellerId === travellerId);
    const drop = have.slice(0, Math.max(0, have.length + files.length - max));
    if (drop.length) {
      await delFiles(drop.map((d) => d.pathname ?? '').filter(Boolean));
      await (await db()).collection(VR).updateOne({ _id: raw._id }, { $pull: { docs: { id: { $in: drop.map((d) => d.id) } } } } as never);
    }
    for (const f of files) { const doc = await storeVRFile(id, f, { reqKey, travellerId, by, fromPortal }); out.push({ id: doc.id, name: `${doc.name} (${it.label})` }); }
    const rk = reviewKey(travellerId, reqKey);
    if (r.review[rk]?.state === 'fix') await (await db()).collection(VR).updateOne({ _id: raw._id }, { $set: { [`review.${rk}.replaced`]: true } });
    return out;
  }
  if (r.status === 'cancelled') throw new HttpError(409, 'This request is cancelled.');
  for (const f of files) checkFile(f, ['pdf', 'jpg', 'png'], MAX_UPLOAD_MB, f.name);
  for (const f of files) { const doc = await storeVRFile(id, f, { reqKey: MSG_FILE, travellerId: '', by, fromPortal }); out.push({ id: doc.id, name: doc.name }); }
  return out;
}
/** The stored bytes of message files, to send them with the email. */
export async function fileAttachments(id: string, ids: string[]) {
  const { readStored } = await import('./filestore');
  const docs = (((await getVR(id)).docs as Stored[]) ?? []).filter((d) => ids.includes(d.id) && d.pathname);
  const out: { filename: string; content: Buffer; contentType: string }[] = [];
  for (const d of docs) { try { out.push({ filename: d.name, content: await readStored(d.pathname!), contentType: d.type }); } catch { /* skip a missing file */ } }
  return out;
}
export async function removeVRDoc(id: string, docId: string, portal = false) {
  const raw = await getVR(id);
  const doc = ((raw.docs as Stored[]) ?? []).find((d) => d.id === docId);
  if (!doc || (portal && doc.reqKey === RECEIPT)) throw new HttpError(404, 'File not found.');
  if (doc.reqKey === MSG_FILE) throw new HttpError(409, 'Files sent with a message stay with it.');
  if (doc.reqKey === RECEIPT) throw new HttpError(409, 'Remove receipts from the application section.');
  if (doc.reqKey === VISA_FILE ? !['process', 'done'].includes(raw.status) : !EDITABLE.includes(raw.status)) throw new HttpError(409, 'This file can’t be removed at this stage.');
  if (doc.pathname) await delFiles([doc.pathname]);
  await (await db()).collection(VR).updateOne({ _id: raw._id }, { $pull: { docs: { id: docId } } } as never);
  return toVR(await getVR(id));
}
export async function openVRDoc(id: string, docId: string, download: boolean, portal = false) {
  const doc = (((await getVR(id)).docs as Stored[]) ?? []).find((d) => d.id === docId);
  if (!doc?.pathname || (portal && doc.reqKey === RECEIPT)) throw new HttpError(404, 'File not found.');
  return fileResponse(doc.pathname, doc.name, doc.type, download);
}

/* ---------- submit, approve, reject, cancel ---------- */
export const submitSchema = z.object({ approval: z.enum(['send', 'skip']).optional(), reason: z.string().trim().max(500).default('') });
type Actor = { kind: 'portal'; who: PortalWho } | { kind: 'staff'; name: string };
export async function submitVR(id: string, actor: Actor, opt: z.infer<typeof submitSchema>) {
  const raw = await getVR(id);
  const r = toVR(raw);
  if (r.status !== 'draft') throw new HttpError(409, 'This request has already been sent.');
  const chk = await checkVR(r);
  if (chk.problems.length) throw new HttpError(409, `Not ready to send: ${chk.problems.slice(0, 3).join(' · ')}${chk.problems.length > 3 ? ` (+${chk.problems.length - 3} more)` : ''}`);
  const ap = await getApproval(r.contactId);
  const needs = ap.on && chk.price.total > ap.above;
  const name = actor.kind === 'portal' ? actor.who.name : actor.name;
  let status: 'approval' | 'submitted' = 'submitted';
  let approval: Record<string, unknown> | null = null;
  if (needs) {
    if (actor.kind === 'portal') { if (visaPerms(actor.who.perms).approve === 'yes') approval = { by: name, at: new Date().toISOString() }; else status = 'approval'; }
    else if (opt.approval === 'skip') { if (opt.reason.length < 3) throw new HttpError(400, 'Say why the agency’s approval is skipped, e.g. “Approved by phone by the manager”.'); approval = { by: name, at: new Date().toISOString(), skipped: true, reason: opt.reason }; }
    else if (opt.approval === 'send') status = 'approval';
    else throw new HttpError(400, 'This agency requires approval: choose to send it for their approval or to skip it.');
  }
  await (await db()).collection(VR).updateOne({ _id: raw._id }, { $set: { status, approval, rejected: null, price: chk.price, submittedAt: new Date(), submittedBy: name } });
  const text = status === 'approval' ? `Sent for the agency’s approval by ${name}. Total ${money(chk.price.total)}.`
    : approval?.skipped ? `Submitted by ${name} at our office; the agency’s approval was skipped: ${approval.reason}.` : `Submitted by ${name}. Total ${money(chk.price.total)}.`;
  await addVRMessage(id, 'system', '', text);
  await logActivity('visarequest', id, name, text);
  await syncLead(id, name, text);
  notifyVR(id, status === 'approval' ? 'needs-approval' : 'submitted');
  return toVR(await getVR(id));
}
export async function decideVR(id: string, who: PortalWho, ok: boolean, reason: string) {
  const raw = await getVR(id);
  const r = toVR(raw);
  if (!canSeeVR(who, r) || visaPerms(who.perms).approve !== 'yes') throw new HttpError(403, 'Your access doesn’t include approving visa requests.');
  if (r.status !== 'approval') throw new HttpError(409, 'This request isn’t waiting for approval.');
  if (!ok && reason.trim().length < 3) throw new HttpError(400, 'Say why, so your colleague can fix it.');
  const at = new Date().toISOString();
  if (ok) await (await db()).collection(VR).updateOne({ _id: raw._id }, { $set: { status: 'submitted', approval: { by: who.name, at } } });
  else await (await db()).collection(VR).updateOne({ _id: raw._id }, { $set: { status: 'draft', rejected: { by: who.name, at, reason: reason.trim() } } });
  const text = ok ? `Approved by ${who.name} and sent to us.` : `Not approved by ${who.name}: ${reason.trim()} Back to draft.`;
  await addVRMessage(id, 'system', '', text);
  await logActivity('visarequest', id, `${who.name}, ${who.contactName}`, text);
  await syncLead(id, who.name, text);
  notifyVR(id, ok ? 'approved' : 'not-approved');
  return toVR(await getVR(id));
}
export async function cancelVR(id: string, by: string, side: 'customer' | 'staff') {
  const raw = await getVR(id);
  if (raw.status === 'cancelled') throw new HttpError(409, 'Already cancelled.');
  if (raw.status === 'done') throw new HttpError(409, 'This request is completed.');
  if (side === 'customer' && !['draft', 'approval'].includes(raw.status)) throw new HttpError(409, 'This request is with our team. Send us a message to cancel it.');
  await (await db()).collection(VR).updateOne({ _id: raw._id }, { $set: { status: 'cancelled', cancelledAt: new Date(), cancelledBy: by } });
  await addVRMessage(id, 'system', '', `Cancelled by ${side === 'staff' ? 'our team' : by}.`);
  await logActivity('visarequest', id, by, 'Cancelled.');
  await syncLead(id, by, `cancelled by ${side === 'staff' ? 'our team' : by}.`);
  if (!['draft', 'approval'].includes(raw.status)) notifyVR(id, 'cancelled');
  return toVR(await getVR(id));
}
export const statusLabel = (s: string) => VR_STATES.find(([k]) => k === s)?.[1] ?? s;

/* ---------- emails ---------- */
/** Who an email is about, for the subject: “Rami Haddad +1”. */
export const whoFor = (r: VisaRequest) => r.travellers.length ? `${travellerName(r.travellers[0])}${r.travellers.length > 1 ? ` +${r.travellers.length - 1}` : ''}` : '';
/** The summary box at the top of every visa email: travellers (passport ending only), visa, dates, who prepared it. */
export function vrDetails(r: VisaRequest): [string, string][] {
  const rows: [string, string][] = [['Request', r.ref]];
  if (r.travellers.length) rows.push([r.travellers.length === 1 ? 'Traveller' : 'Travellers', r.travellers.map((t) => `${travellerName(t)}${t.passportNumber ? ` · passport …${t.passportNumber.slice(-4)}` : ''}`).join('\n')]);
  rows.push(['Visa', `${r.destName}, ${r.productName}`]);
  if (r.travelDate) rows.push(['Travel date', `${fmtD(r.travelDate)}${r.returnDate ? ` to ${fmtD(r.returnDate)}` : ''}`]);
  if (r.contactType !== 'customer' && r.createdBy) rows.push(['Prepared by', r.source === 'staff' ? `${r.createdBy} (our team)` : r.createdBy]);
  return rows;
}
type VREvent = 'submitted' | 'needs-approval' | 'approved' | 'not-approved' | 'staff-message' | 'customer-message' | 'cancelled' | 'accepted' | 'info-needed' | 'resubmitted' | 'lodged' | 'outcome';
export function notifyVR(id: string, ev: VREvent) {
  try {
    after(async () => {
      try {
        const { appUrl, layout, mailReady, sendMail, getMailSettings } = await import('./mail');
        if (!(await mailReady())) return;
        const r = toVR(await getVR(id));
        const base = await appUrl();
        const title = `${r.ref}: ${r.productName}`;
        const details = vrDetails(r);
        const subj = (s: string) => (whoFor(r) ? `${s} · ${whoFor(r)}` : s);
        // Files sent with the latest message go with its email.
        const lastMsg = r.messages.filter((m) => m.side !== 'system').at(-1);
        let cache: { filename: string; content: Buffer; contentType: string }[] | null = null;
        const files = async () => ((ev === 'staff-message' || ev === 'customer-message' || ev === 'info-needed') && lastMsg?.files?.length ? (cache ??= await fileAttachments(id, lastMsg.files.map((f) => f.id))) : undefined);
        const portalTo = async (pick: (u: WithId<Document>, p: Perms) => boolean, subject: string, paragraphs: string[]) => {
          const { getRoles } = await import('./portal');
          const roles = await getRoles();
          const users = await (await db()).collection('portalUsers').find({ contactId: r.contactId, active: { $ne: false }, passwordHash: { $type: 'string' } }).toArray();
          const to = users.filter((u) => { const role = roles.find((x) => x.id === u.roleId && x.side === 'customer'); return role && pick(u, role.perms); }).map((u) => String(u.email));
          if (!to.length) return;
          const m = await layout({ heading: subject, details, paragraphs, button: { text: 'Open the visa request', url: `${base}/portal/visas/${id}` }, footer: 'You get this email because you use our customer portal.' });
          await sendMail({ to, subject: subj(subject), ...m, kind: `visa-${ev}`, ref: { model: 'visarequest', id }, attachments: await files() });
        };
        const staffTo = async (subject: string, paragraphs: string[]) => {
          const to = (await getMailSettings()).notifyTo.split(/[,;\s]+/).filter((x) => x.includes('@'));
          if (!to.length) return;
          const m = await layout({ heading: subject, details: [...details.slice(0, 1), ['Client', r.contactName], ...details.slice(1)], paragraphs, button: { text: 'Open in the ERP', url: `${base}/visas/requests/${id}` } });
          await sendMail({ to, subject: subj(subject), ...m, kind: `visa-${ev}`, ref: { model: 'visarequest', id }, attachments: await files() });
        };
        const creator = (u: WithId<Document>) => String(u._id) === r.createdById;
        // Individual customers have no portal: the emails that matter go to the address on their contact.
        const b2c = async (subject: string, paragraphs: string[]) => {
          if (r.contactType !== 'customer') return;
          const c = await (await db()).collection('contacts').findOne({ _id: new ObjectId(r.contactId) }, { projection: { email: 1 } });
          if (!c?.email) return;
          const m = await layout({ heading: subject, details, paragraphs });
          await sendMail({ to: String(c.email), subject: subj(subject), ...m, kind: `visa-${ev}`, ref: { model: 'visarequest', id }, attachments: await files() });
        };
        const followers = (u: WithId<Document>, p: Perms) => creator(u) || visaPerms(p).approve === 'yes';
        const last = r.messages.filter((m) => m.side !== 'system').at(-1)?.text ?? '';
        switch (ev) {
          case 'needs-approval': return portalTo((_u, p) => visaPerms(p).approve === 'yes', `Approval needed: visa request ${r.ref}`, [`${r.createdBy} prepared ${title} for ${r.travellers.length} traveller(s), ${money(r.price?.total ?? 0)}.`, 'Open it to approve and send it to us, or return it with a note.']);
          case 'approved': await staffTo(`New visa request ${r.ref} from ${r.contactName}`, [`${title}, ${r.travellers.length} traveller(s), ${money(r.price?.total ?? 0)}. Approved by ${r.approval?.by}.`]);
            return portalTo((u) => creator(u), `Visa request ${r.ref} approved`, [`${r.approval?.by} approved ${title}. It has been sent to us.`]);
          case 'not-approved': return portalTo((u) => creator(u), `Visa request ${r.ref} returned`, [`${r.rejected?.by} didn’t approve ${title}: ${r.rejected?.reason}`, 'Fix it and send it again.']);
          case 'submitted': return r.source === 'staff' ? portalTo((u, p) => visaPerms(p).visas !== 'none' && (creator(u) || p.scope === 'account'), `Visa request ${r.ref} submitted for you`, [`Our team submitted ${title} for your account. You can follow it in the portal.`])
            : staffTo(`New visa request ${r.ref} from ${r.contactName}`, [`${title}, ${r.travellers.length} traveller(s), ${money(r.price?.total ?? 0)}.`]);
          case 'customer-message': return staffTo(`Message on visa request ${r.ref}`, [`${r.contactName}: ${last}`]);
          case 'staff-message': await b2c(`About your visa request ${r.ref}`, [last]);
            return portalTo((u, p) => creator(u) || visaPerms(p).approve === 'yes', `Message on visa request ${r.ref}`, [last]);
          case 'cancelled': return staffTo(`Visa request ${r.ref} cancelled`, [`${title} from ${r.contactName} was cancelled.`]);
          case 'accepted': return portalTo(followers, `Visa request ${r.ref} accepted`, [`Our visa team accepted ${title} and is reviewing it.`]);
          case 'info-needed': await b2c(`Information needed for your visa request ${r.ref}`, [last, 'Please reply to us by email or WhatsApp.']);
            return portalTo(followers, `Information needed: visa request ${r.ref}`, [last, 'Open the request to update the answers and files, then send it back to us.']);
          case 'resubmitted': return staffTo(`Visa request ${r.ref}: information sent back`, [`${r.contactName} updated ${title} and sent it back.`]);
          case 'lodged': { const how = viaOf(r) === 'online' ? 'online' : viaOf(r) === 'embassy' ? 'to the embassy' : 'for processing';
            await b2c(`Your visa application ${r.ref} is submitted`, [`We’ve submitted your ${r.productName} application ${how}${r.embassy.expectedDate ? `; the decision is expected around ${fmtD(r.embassy.expectedDate)}` : ''}.`]);
            return portalTo(followers, `Visa request ${r.ref}: application submitted ${how}`, [`${title} has been submitted ${how}${r.embassy.expectedDate ? `; the decision is expected around ${fmtD(r.embassy.expectedDate)}` : ''}.`]); }
          case 'outcome': {
            const lines = r.travellers.filter((t) => r.outcomes[t.id]).map((t) => `${travellerName(t)}: ${r.outcomes[t.id].result === 'approved' ? `approved${r.outcomes[t.id].validTo ? `, valid until ${fmtD(r.outcomes[t.id].validTo)}` : ''}` : `refused (${r.outcomes[t.id].reason})`}`);
            await b2c(`Your visa request ${r.ref}: update`, [...lines, 'We’ll send you the visa documents.']);
            return portalTo((u, p) => followers(u, p) || p.scope === 'account', r.status === 'done' ? `Visa request ${r.ref} completed` : `Visa request ${r.ref}: decision`, [...lines, 'Approved visas can be downloaded from the request in the portal.']);
          }
        }
      } catch (e) { console.error('Visa notification failed', e); }
    });
  } catch { /* outside a request */ }
}
void C;

/* ---------- the CRM: one opportunity per visa request ---------- */
const STAGE_FOR: Record<string, string> = { submitted: 'new', review: 'qualified', info: 'qualified', process: 'qualified', cancelled: 'lost' };
const RANK: Record<string, number> = { new: 0, qualified: 1, quoted: 2, won: 3, lost: 3 };
/** Creates the opportunity when a request reaches us (unless it came from one), and keeps it in step. */
export async function syncLead(id: string, by: string, note: string) {
  const d = await db();
  const r = toVR(await getVR(id));
  let leadId = r.leadId;
  const title = `${r.ref} · ${r.productName} · ${r.travellers.length} traveller${r.travellers.length === 1 ? '' : 's'}`;
  const value = r.price?.total ?? 0;
  if (!leadId && r.status === 'submitted') {
    const { nextLeadRef } = await import('./enquiries');
    const ref = await nextLeadRef();
    const ins = await d.collection('leads').insertOne({
      ref, title, contactId: r.contactId, stage: 'new', destination: r.destName, travelDate: r.travelDate, pax: r.travellers.length, budget: value,
      notes: `Visa request ${r.ref}: ${r.productName}, ${countryName(r.passport)} passport, living in ${countryName(r.residence)}.`,
      source: 'Visa request', visaRequestId: id, visaRef: r.ref, createdAt: new Date(), createdBy: r.source === 'staff' ? by : 'B2B portal',
    });
    leadId = String(ins.insertedId);
    await d.collection(VR).updateOne({ _id: new ObjectId(id) }, { $set: { leadId, leadRef: ref } });
    await logActivity('lead', leadId, by, `Created from visa request ${r.ref}. ${note}`);
    return;
  }
  if (!leadId || !ObjectId.isValid(leadId)) return;
  const lead = await d.collection('leads').findOne({ _id: new ObjectId(leadId) });
  if (!lead) return;
  const set: Record<string, unknown> = { budget: value || lead.budget, pax: r.travellers.length || lead.pax, travelDate: r.travelDate || lead.travelDate };
  const stage = r.status === 'done' ? (Object.values(r.outcomes).some((o) => o.result === 'approved') ? 'won' : 'lost') : STAGE_FOR[r.status];
  // Only an opportunity created by the request is closed by it; one the request started from stays open for other business.
  if (stage === 'won' || (stage === 'lost' && r.status === 'done')) set.stage = stage;
  else if (stage && stage !== 'lost' && lead.stage !== 'won' && lead.stage !== 'lost' && (RANK[stage] ?? 0) > (RANK[String(lead.stage)] ?? 0)) set.stage = stage;
  else if (stage === 'lost' && lead.source === 'Visa request' && lead.stage !== 'won') set.stage = stage;
  await d.collection('leads').updateOne({ _id: lead._id }, { $set: set });
  await logActivity('lead', leadId, by, `Visa request ${r.ref}: ${note}`);
}
export function leadNote(id: string, by: string, note: string) {
  try { after(async () => { try { await syncLead(id, by, note); } catch (e) { console.error('CRM sync failed', e); } }); }
  catch { void syncLead(id, by, note).catch(() => null); }
}
