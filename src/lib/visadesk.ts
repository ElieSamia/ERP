import { randomBytes, randomUUID } from 'crypto';
import { z } from 'zod';
import { ObjectId } from 'mongodb';
import { db } from './db';
import { HttpError } from './api';
import { logActivity } from './activity';
import { todayISO } from './constants';
import { putFile } from './filestore';
import { getProduct, visaSettings } from './visadb';
import { MAX_UPLOAD_MB, MIME, RECEIPT, RECEIPT_KINDS, VISA_FILE, fmtD, isOnline, reviewKey, viaOf, travellerName, type VStep, type VisaRequest } from './visa';
import { VR, addVRMessage, checkVR, getVR, notifyVR, syncLead, toVR } from './visareq';

/**
 * The visa desk: accept (booking + draft invoice, checklist), review item by item, ask for what's missing, the
 * embassy step, the outcome per traveller with the visa file, and closing. Every change keeps the CRM in step.
 */
const iso = (d = new Date()) => d.toISOString();
const addDays = (date: string, n: number) => { if (!/^\d{4}-\d{2}-\d{2}/.test(date)) return ''; const x = new Date(date.slice(0, 10) + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
async function userName(id: string) {
  if (!ObjectId.isValid(id)) return '';
  const u = await (await db()).collection('users').findOne({ _id: new ObjectId(id) }, { projection: { name: 1 } });
  return u ? String(u.name) : '';
}

/** Due dates from each step's rule: counted from submission, acceptance, travel, the appointment, the decision or the previous step. */
export function computeSteps(r: VisaRequest, steps: VStep[]): VStep[] {
  return steps.map((s, i) => {
    const d = s.days || 0;
    const due = s.dueKind === 'afterSubmitted' ? addDays(r.submittedAt, d)
      : s.dueKind === 'afterAccepted' ? addDays(r.acceptedAt, d)
        : s.dueKind === 'beforeTravel' ? addDays(r.travelDate, -d)
          : s.dueKind === 'onAppointment' ? addDays(r.embassy.appointmentDate, d)
            : s.dueKind === 'onDecision' ? addDays(r.embassy.expectedDate, d)
              : s.dueKind === 'afterPrevious' ? (i > 0 && steps[i - 1].done ? addDays(steps[i - 1].doneAt, d) : '')
                : '';
    return { ...s, due };
  });
}
async function saveSteps(id: string) {
  const r = toVR(await getVR(id));
  await (await db()).collection(VR).updateOne({ _id: new ObjectId(id) }, { $set: { steps: computeSteps(r, r.steps) } });
}

/** The product's checklist as steps on one request, with owners resolved. */
async function buildSteps(p: Awaited<ReturnType<typeof getProduct>> | null, assignedId: string): Promise<VStep[]> {
  const steps: VStep[] = (p?.checklist ?? []).map((s) => ({
    id: s.id, title: s.title, dueKind: s.due, days: s.days, due: '', followUp: s.followUp && s.due !== 'none',
    userId: s.who === 'user' ? s.whoId : s.who === 'assigned' ? assignedId : '', userName: '', roleId: s.who === 'role' ? s.whoId : '', done: false, doneAt: '', doneBy: '',
  }));
  for (const s of steps) if (s.userId) s.userName = (await userName(s.userId)) || '';
  if (steps.some((s) => s.roleId)) {
    const roles = await (await import('./roles')).listRoles();
    for (const s of steps) if (s.roleId) s.userName = `anyone with the role ${roles.find((x) => x.id === s.roleId)?.name ?? s.roleId}`;
  }
  return steps;
}
/** A request accepted before its product had a checklist picks it up now. */
export async function addChecklist(id: string, by: string) {
  const r = toVR(await getVR(id));
  if (!['review', 'info', 'process'].includes(r.status)) throw new HttpError(409, 'The checklist can be added while the request is being processed.');
  if (r.steps.length) throw new HttpError(409, 'This request already has its checklist.');
  const p = await getProduct(r.productId).catch(() => null);
  const steps = await buildSteps(p, r.assignedId);
  if (!steps.length) throw new HttpError(409, 'This visa product has no checklist yet. Add the steps in Visa setup first.');
  await (await db()).collection(VR).updateOne({ _id: new ObjectId(id) }, { $set: { steps: computeSteps(r, steps) } });
  await logActivity('visarequest', id, by, `Checklist added from the visa product (${steps.length} steps).`);
  return toVR(await getVR(id));
}

/* ---------- accept ---------- */
export const acceptSchema = z.object({ assignedId: z.string().max(40).default(''), invoice: z.boolean().default(true) });
export async function acceptVR(id: string, me: { sub: string; name: string }, x: z.infer<typeof acceptSchema>) {
  const d = await db();
  const r = toVR(await getVR(id));
  if (r.status !== 'submitted') throw new HttpError(409, 'Only a newly submitted request can be accepted.');
  const assignedId = x.assignedId || me.sub;
  const assignedName = (await userName(assignedId)) || me.name;
  const p = await getProduct(r.productId).catch(() => null);
  const acceptedAt = iso();
  const base: VisaRequest = { ...r, assignedId, assignedName, acceptedAt };
  const steps = await buildSteps(p, assignedId);
  const set: Record<string, unknown> = { status: 'review', assignedId, assignedName, acceptedAt: new Date(acceptedAt), acceptedBy: me.name, steps: computeSteps(base, steps) };
  // How it will be applied for, from the product (the team can change it in the application section).
  const via = !p || p.applyVia === 'auto' ? (isOnline(r.productType) ? 'online' : 'embassy') : p.applyVia;
  const provider = via === 'provider' && p?.supplierId && ObjectId.isValid(p.supplierId) ? await d.collection('contacts').findOne({ _id: new ObjectId(p.supplierId) }, { projection: { name: 1 } }) : null;
  set.embassy = { ...r.embassy, via, where: r.embassy.where || p?.applyName || '', providerId: provider ? String(provider._id) : '', providerName: provider ? String(provider.name) : '' };
  // The money: one booking with a visa line per traveller (sold at the request price, cost from the product), and its draft invoice.
  if (x.invoice && r.price && r.price.total > 0 && !r.bookingId) {
    const { nextBookingRef } = await import('./bookings');
    const ref = await nextBookingRef();
    const cost = p?.cost ?? 0;
    const lines = r.price.lines.map((l) => ({
      id: randomBytes(8).toString('hex'), type: 'visa', desc: `${r.productName} (${r.destName}) – ${l.name}${l.child ? ', child' : ''}${l.express ? ', express' : ''}`,
      date: r.travelDate, dateTo: '', supplierId: p?.supplierId ?? '', cost, markup: Math.round((l.total - cost) * 100) / 100, markupType: 'amount',
    }));
    const b = await d.collection('bookings').insertOne({
      ref, contactId: r.contactId, tripType: 'service', bookingDate: todayISO(), origin: 'BEY', destination: '', destinationName: r.destName, departDate: '', returnDate: '',
      travellers: r.travellers.map(travellerName).join(', '), tripNotes: '', notes: `From visa request ${r.ref}: ${r.productName}.`, lines, docs: [], status: 'confirmed',
      leadId: r.leadId || undefined, visaRequestId: id, createdAt: new Date(), createdBy: me.name,
    });
    const bookingId = String(b.insertedId);
    await logActivity('booking', bookingId, me.name, `Booking ${ref} created from visa request ${r.ref}.`);
    const { invoiceFromBooking } = await import('./finance');
    const invoiceId = await invoiceFromBooking(bookingId, me.name);
    Object.assign(set, { bookingId, bookingRef: ref, invoiceId });
    if (r.leadId && ObjectId.isValid(r.leadId)) await d.collection('leads').updateOne({ _id: new ObjectId(r.leadId), bookingId: { $in: [null, ''] } }, { $set: { bookingId } });
  }
  await d.collection(VR).updateOne({ _id: new ObjectId(id) }, { $set: set });
  await addVRMessage(id, 'system', '', 'Accepted: our visa team is reviewing your request.');
  await logActivity('visarequest', id, me.name, `Accepted and assigned to ${assignedName}.${set.bookingRef ? ` Booking ${set.bookingRef} and a draft invoice created.` : ''}`);
  await syncLead(id, me.name, `accepted by ${me.name}, assigned to ${assignedName}.`);
  notifyVR(id, 'accepted');
  return toVR(await getVR(id));
}
export async function assignVR(id: string, userId: string, by: string) {
  const name = await userName(userId);
  if (!name) throw new HttpError(400, 'Choose a user.');
  const r = toVR(await getVR(id));
  // Steps that were for the previous assignee follow the new one.
  const steps = r.steps.map((s) => (!s.roleId && s.userId === r.assignedId ? { ...s, userId, userName: name } : s));
  await (await db()).collection(VR).updateOne({ _id: new ObjectId(id) }, { $set: { assignedId: userId, assignedName: name, steps } });
  await logActivity('visarequest', id, by, `Assigned to ${name}.`);
  return toVR(await getVR(id));
}

/* ---------- review and asking for information ---------- */
export const reviewSchema = z.object({ travellerId: z.string().max(40).default(''), reqKey: z.string().min(1).max(60), state: z.enum(['ok', 'fix', '']), note: z.string().trim().max(500).default('') });
export async function reviewItem(id: string, x: z.infer<typeof reviewSchema>) {
  const r = toVR(await getVR(id));
  if (!['review', 'info', 'process'].includes(r.status)) throw new HttpError(409, 'Accept the request first.');
  if (x.state === 'fix' && !x.note) throw new HttpError(400, 'Say what needs fixing, so the client knows.');
  const k = `review.${reviewKey(x.travellerId, x.reqKey).replace(/\./g, '_')}`;
  await (await db()).collection(VR).updateOne({ _id: new ObjectId(id) }, x.state ? { $set: { [k]: { state: x.state, note: x.note } } } : { $unset: { [k]: '' } });
  return toVR(await getVR(id));
}
export async function askVR(id: string, text: string, by: string, to = '', notify = true) {
  const r = toVR(await getVR(id));
  if (r.status !== 'review' && r.status !== 'process') throw new HttpError(409, 'You can ask for information while reviewing or processing the request.');
  const fixes = Object.entries(r.review).filter(([, v]) => v.state === 'fix');
  if (!fixes.length && !text.trim()) throw new HttpError(400, 'Mark the items that need fixing, or write what you need.');
  const name = (key: string) => {
    const [tid, reqKey] = key.split('|');
    const t = r.travellers.find((x) => x.id === tid);
    return `${t ? `${travellerName(t)}: ` : ''}${PROFILE_LABEL[reqKey] ?? reqKey}`;
  };
  const chk = await checkVR(r);
  const label = (key: string) => {
    const [tid, reqKey] = key.split('|');
    const it = (tid === 'request' ? chk.requestItems : chk.forms[tid] ?? []).find((i) => i.key === reqKey);
    const t = r.travellers.find((x) => x.id === tid);
    return it ? `${t ? `${travellerName(t)}: ` : ''}item ${it.n}, ${it.label}` : name(key);
  };
  const lines = fixes.map(([k, v]) => `• ${label(k)}: ${v.note}`);
  const msg = ['We need a few things before we can continue:', ...lines, text.trim()].filter(Boolean).join('\n');
  await (await db()).collection(VR).updateOne({ _id: new ObjectId(id) }, { $set: { status: 'info', infoFrom: r.status } });
  await addVRMessage(id, 'staff', by, msg, to);
  await logActivity('visarequest', id, by, `Information asked from the client (${fixes.length} item${fixes.length === 1 ? '' : 's'}).`);
  await syncLead(id, by, 'information asked from the client.');
  if (notify) notifyVR(id, 'info-needed');
  return toVR(await getVR(id));
}
const PROFILE_LABEL: Record<string, string> = { profile: 'Traveller details (names, birth date, passport)', givenName: 'Given names', familyName: 'Family name', bornOn: 'Date of birth', passportNumber: 'Passport number', passportExpiry: 'Passport expiry' };
export async function resubmitVR(id: string, by: string, side: 'customer' | 'staff') {
  const raw = await getVR(id);
  if (raw.status !== 'info') throw new HttpError(409, 'This request isn’t waiting for information.');
  await (await db()).collection(VR).updateOne({ _id: raw._id }, { $set: { status: raw.infoFrom === 'process' ? 'process' : 'review' } });
  await addVRMessage(id, 'system', '', `Answers sent back to our visa team by ${by}.`);
  await logActivity('visarequest', id, by, 'Information sent back.');
  await syncLead(id, by, 'the client sent the information back.');
  if (side === 'customer') notifyVR(id, 'resubmitted');
  return toVR(await getVR(id));
}

/* ---------- the application (online, or at the embassy / VFS) ---------- */
const date = z.union([z.literal(''), z.string().regex(/^\d{4}-\d{2}-\d{2}$/)]).default('');
export const embassySchema = z.object({
  appRef: z.string().trim().max(100).default(''), appointmentDate: date, appointmentPlace: z.string().trim().max(200).default(''), lodgedDate: date, expectedDate: date,
  where: z.string().trim().max(200).default(''), paidDate: date, payRef: z.string().trim().max(100).default(''),
  via: z.enum(['online', 'embassy', 'provider', '']).default(''), providerId: z.string().max(40).default(''),
  providerFee: z.preprocess((v) => (v === '' || v == null ? null : v), z.coerce.number().min(0).nullable()).default(null), providerInvoice: z.string().trim().max(100).default(''),
  lodge: z.boolean().default(false),
});
const VIA_WORD: Record<string, [string, string]> = {
  online: ['Applied online', 'We’ve submitted your application online'],
  embassy: ['Applied at the embassy', 'We’ve submitted your application to the embassy'],
  provider: ['Sent to the provider', 'Your application has been submitted for processing'],
};
/**
 * Through a provider, once sent: the purchase order (request for quotation) for the provider's fees, from the
 * booking's visa lines. A draft order follows later changes of provider or fee; a confirmed or billed one is left
 * alone, with a note for accounts.
 */
async function providerPO(r: VisaRequest, bookingId: string, e: { providerId: string; providerInvoice: string; appRef: string }, providerName: string, by: string) {
  const d = await db();
  const b = await d.collection('bookings').findOne({ _id: new ObjectId(bookingId) });
  if (!b) return;
  const visa = ((b.lines as { id: string; type: string; desc: string; cost: number; poId?: string }[]) ?? []).filter((l) => l.type === 'visa');
  const poId = visa.find((l) => l.poId)?.poId;
  const notes = `Visa request ${r.ref}${e.appRef ? `, provider reference ${e.appRef}` : ''}.`;
  if (poId && ObjectId.isValid(poId)) {
    const po = await d.collection('purchases').findOne({ _id: new ObjectId(poId) });
    if (po?.status === 'draft') {
      await d.collection('purchases').updateOne({ _id: po._id }, { $set: {
        supplierId: e.providerId, notes, billRef: e.providerInvoice || String(po.billRef ?? ''),
        lines: visa.map((l) => ({ id: randomUUID(), type: 'visa', desc: `${b.ref}: ${l.desc}`, amount: Number(l.cost) || 0, vat: 0 })),
      } });
      await d.collection(VR).updateOne({ _id: new ObjectId(r.id) }, { $set: { purchaseId: poId, purchaseRef: String(po.ref) } });
      await logActivity('purchase', poId, by, `Updated from visa request ${r.ref}: ${providerName}.`);
    } else if (po && po.status !== 'cancelled') {
      await noteVR(r.id, `Purchase order ${po.ref} is already ${po.status}: update it by hand if the provider or fee changed.`, 'System');
    }
    return;
  }
  const { purchasesFromBooking } = await import('./finance');
  const made = await purchasesFromBooking(bookingId, by, visa.map((l) => l.id), { notes, billRef: e.providerInvoice });
  if (!made.length) return;
  const po = await d.collection('purchases').findOne({ ref: made[0] });
  await d.collection(VR).updateOne({ _id: new ObjectId(r.id) }, { $set: { purchaseId: String(po?._id ?? ''), purchaseRef: made[0] } });
  await logActivity('visarequest', r.id, by, `Purchase order ${made[0]} created for ${providerName}.`);
}
export async function embassyVR(id: string, x: z.infer<typeof embassySchema>, by: string) {
  const d = await db();
  const r = toVR(await getVR(id));
  if (!['review', 'process', 'info'].includes(r.status)) throw new HttpError(409, 'Accept the request first.');
  const { lodge, ...embassy } = x;
  const via = embassy.via || viaOf(r);
  embassy.via = via;
  if (via !== 'embassy') { embassy.appointmentDate = ''; embassy.appointmentPlace = ''; }
  let providerName = '';
  if (via === 'provider') {
    if (embassy.providerId) {
      const c = ObjectId.isValid(embassy.providerId) ? await d.collection('contacts').findOne({ _id: new ObjectId(embassy.providerId) }, { projection: { name: 1, type: 1, alsoSupplier: 1 } }) : null;
      if (!c || !(c.type === 'supplier' || (c.type === 'agency' && c.alsoSupplier))) throw new HttpError(400, 'Choose the provider among your suppliers.');
      providerName = String(c.name);
    } else if (lodge) throw new HttpError(400, 'Choose the provider before marking it as sent.');
  } else { embassy.providerId = ''; embassy.providerFee = null; embassy.providerInvoice = ''; }
  if (lodge && !embassy.lodgedDate) embassy.lodgedDate = todayISO();
  const now = todayISO(), appliedLbl = via === 'provider' ? 'Sent to the provider on' : 'Applied on';
  if (embassy.lodgedDate && embassy.lodgedDate > now) throw new HttpError(400, `${appliedLbl} can’t be in the future.`);
  if (embassy.paidDate && embassy.paidDate > now) throw new HttpError(400, `${via === 'provider' ? 'Provider paid on' : 'Government fee paid on'} can’t be in the future.`);
  if (embassy.expectedDate && embassy.lodgedDate && embassy.expectedDate < embassy.lodgedDate) throw new HttpError(400, `Decision expected can’t be before the “${appliedLbl}” date.`);
  if (embassy.appointmentDate && r.acceptedAt && embassy.appointmentDate < r.acceptedAt.slice(0, 10)) throw new HttpError(400, 'The appointment can’t be before the request was accepted.');
  const set: Record<string, unknown> = { embassy: { ...embassy, providerName } };
  if (lodge) { if (r.status !== 'review') throw new HttpError(409, 'Only a request under review can be marked as applied.'); set.status = 'process'; }
  await d.collection(VR).updateOne({ _id: new ObjectId(id) }, { $set: set });
  await saveSteps(id);
  // Through a provider: the booking's visa lines cost the provider's fee and are owed to them; the selling price stays.
  if (via === 'provider' && r.bookingId && ObjectId.isValid(r.bookingId) && embassy.providerId) {
    const b = await d.collection('bookings').findOne({ _id: new ObjectId(r.bookingId) });
    if (b) {
      const lines = ((b.lines as { type: string; cost: number; markup: number; markupType: string; supplierId: string }[]) ?? []).map((l) => {
        if (l.type !== 'visa') return l;
        const sell = l.cost + (l.markupType === 'amount' ? l.markup : (l.cost * l.markup) / 100);
        const cost = embassy.providerFee ?? l.cost;
        return { ...l, supplierId: embassy.providerId, cost, markup: Math.round((sell - cost) * 100) / 100, markupType: 'amount' };
      });
      await d.collection('bookings').updateOne({ _id: b._id }, { $set: { lines } });
      if (lodge || r.status === 'process') await providerPO(r, String(b._id), embassy, providerName, by);
    }
  }
  const [staffWord, clientWord] = VIA_WORD[via];
  const what = [via === 'provider' ? providerName && `provider ${providerName}` : embassy.where && (via === 'online' ? `on ${embassy.where}` : `at ${embassy.where}`), embassy.appRef && `reference ${embassy.appRef}`,
    embassy.appointmentDate && `appointment ${fmtD(embassy.appointmentDate)}${embassy.appointmentPlace ? ` at ${embassy.appointmentPlace}` : ''}`,
    embassy.paidDate && `fee paid ${fmtD(embassy.paidDate)}${embassy.payRef ? ` (${embassy.payRef})` : ''}`,
    via === 'provider' && embassy.providerFee != null && `provider fee ${embassy.providerFee} per traveller`, embassy.providerInvoice && `provider invoice ${embassy.providerInvoice}`,
    embassy.expectedDate && `decision expected ${fmtD(embassy.expectedDate)}`].filter(Boolean).join(', ');
  const applied = `${staffWord} on ${fmtD(embassy.lodgedDate)}`;
  if (lodge) {
    await addVRMessage(id, 'system', '', `${clientWord} on ${fmtD(embassy.lodgedDate)}${embassy.expectedDate ? `; decision expected around ${fmtD(embassy.expectedDate)}` : ''}.`);
    notifyVR(id, 'lodged');
  }
  await logActivity('visarequest', id, by, `${lodge ? applied : 'Application details updated'}${what ? `: ${what}` : ''}.`);
  if (lodge) await syncLead(id, by, `${applied.toLowerCase()}.`);
  return toVR(await getVR(id));
}

/* ---------- receipts and invoices for the application (staff only) ---------- */
/**
 * A government fee receipt, provider invoice or other proof of payment. Kept after the travellers' documents are
 * deleted, never shown in the portal, and copied to the booking's documents (not shared) for accounts.
 */
export async function addReceipt(id: string, form: FormData, by: string) {
  const r = toVR(await getVR(id));
  if (!['review', 'info', 'process', 'done'].includes(r.status)) throw new HttpError(409, 'Accept the request first.');
  const file = form.get('file'), kind = String(form.get('kind') || 'other');
  const amt = String(form.get('amount') ?? '').trim(), amount = amt === '' ? null : Number(amt);
  if (!(file instanceof File) || !file.size) throw new HttpError(400, 'Choose a file.');
  if (!RECEIPT_KINDS.some(([k]) => k === kind)) throw new HttpError(400, 'Choose what the file is.');
  if (amount != null && (!Number.isFinite(amount) || amount < 0)) throw new HttpError(400, 'Use a valid amount.');
  if (![...MIME.pdf, ...MIME.jpg, ...MIME.png].includes(file.type)) throw new HttpError(415, 'Upload a PDF, JPG or PNG.');
  if (file.size > MAX_UPLOAD_MB * 1024 * 1024) throw new HttpError(413, `The file is over ${MAX_UPLOAD_MB} MB.`);
  const { storeVRFile } = await import('./visareq');
  await storeVRFile(id, file, { reqKey: RECEIPT, travellerId: '', by, kind, amount });
  const what = RECEIPT_KINDS.find(([k]) => k === kind)?.[1] ?? 'Receipt';
  if (r.bookingId && ObjectId.isValid(r.bookingId)) {
    const pathname = await putFile(`bookings/${r.bookingId}/${file.name.replace(/[^\w.\-]+/g, '_').slice(-80)}`, file);
    await (await db()).collection('bookings').updateOne({ _id: new ObjectId(r.bookingId) }, { $push: { docs: { id: randomUUID(), kind: 'other', traveller: `${what} · ${r.ref}`, name: file.name.slice(0, 160), size: file.size, type: file.type, pathname, at: iso(), by, shared: 'no' } } } as never);
  }
  await logActivity('visarequest', id, by, `${what} added: ${file.name}${amount != null ? ` (${amount})` : ''}.`);
  return toVR(await getVR(id));
}
export async function removeReceipt(id: string, docId: string, by: string) {
  const raw = await getVR(id);
  const doc = ((raw.docs as { id: string; reqKey: string; name: string; pathname?: string }[]) ?? []).find((x) => x.id === docId && x.reqKey === RECEIPT);
  if (!doc) throw new HttpError(404, 'File not found.');
  const { delFiles } = await import('./filestore');
  if (doc.pathname) await delFiles([doc.pathname]);
  await (await db()).collection(VR).updateOne({ _id: raw._id }, { $pull: { docs: { id: docId } } } as never);
  await logActivity('visarequest', id, by, `Receipt removed: ${doc.name}. The copy on the booking stays.`);
  return toVR(await getVR(id));
}

/* ---------- the visa file and the outcome ---------- */
export async function addVisaFile(id: string, form: FormData, by: string) {
  const r = toVR(await getVR(id));
  if (r.status !== 'process' && r.status !== 'done') throw new HttpError(409, 'Upload the visa once the application is submitted.');
  const file = form.get('file'), travellerId = String(form.get('travellerId') || '');
  if (!(file instanceof File) || !file.size) throw new HttpError(400, 'Choose a file.');
  if (!r.travellers.some((t) => t.id === travellerId)) throw new HttpError(400, 'Choose the traveller.');
  if (![...MIME.pdf, ...MIME.jpg, ...MIME.png].includes(file.type)) throw new HttpError(415, 'Upload the visa as PDF, JPG or PNG.');
  if (file.size > MAX_UPLOAD_MB * 1024 * 1024) throw new HttpError(413, `The file is over ${MAX_UPLOAD_MB} MB.`);
  const pathname = await putFile(`${VR}/${id}/visa-${file.name.replace(/[^\w.\-]+/g, '_').slice(-60)}`, file);
  const doc = { id: randomUUID(), reqKey: VISA_FILE, travellerId, name: file.name.slice(0, 160), size: file.size, type: file.type, at: iso(), by, pathname };
  await (await db()).collection(VR).updateOne({ _id: new ObjectId(id) }, { $push: { docs: doc } } as never);
  return toVR(await getVR(id));
}
export const outcomeSchema = z.object({
  travellerId: z.string().min(1), result: z.enum(['approved', 'refused', '']), visaNo: z.string().trim().max(60).default(''),
  validFrom: date, validTo: date, reason: z.string().trim().max(1000).default(''),
  /** Email the client. Default: only when the result is new or changes, not for corrections. */ notify: z.boolean().optional(),
});
export async function outcomeVR(id: string, x: z.infer<typeof outcomeSchema>, by: string) {
  const r = toVR(await getVR(id));
  if (r.status !== 'process' && r.status !== 'done') throw new HttpError(409, 'Record outcomes once the application is submitted.');
  const t = r.travellers.find((y) => y.id === x.travellerId);
  if (!t) throw new HttpError(400, 'Traveller not found.');
  const d = await db();
  const outcomes = { ...r.outcomes };
  if (!x.result) delete outcomes[t.id];
  else {
    if (x.result === 'approved' && !r.docs.some((dd) => dd.reqKey === VISA_FILE && dd.travellerId === t.id)) throw new HttpError(400, `Upload ${travellerName(t)}’s visa first.`);
    if (x.result === 'approved' && x.validFrom && x.validTo && x.validTo <= x.validFrom) throw new HttpError(400, '“Valid until” must be after “Valid from”.');
    if (x.result === 'refused' && x.reason.length < 3) throw new HttpError(400, 'Record the reason for the refusal (the embassy’s, if given).');
    outcomes[t.id] = { result: x.result, visaNo: x.visaNo, validFrom: x.validFrom, validTo: x.validTo, reason: x.reason, at: iso(), by };
  }
  const all = r.travellers.every((y) => outcomes[y.id]);
  const set: Record<string, unknown> = { outcomes, status: all ? 'done' : 'process' };
  if (all) set.closedAt = new Date();
  await d.collection(VR).updateOne({ _id: new ObjectId(id) }, all ? { $set: set } : { $set: set, $unset: { closedAt: '' } });
  const prev = r.outcomes[t.id];
  const changed = !!x.result && prev?.result !== x.result;
  const notify = !!x.result && (x.notify ?? changed);
  const text = !x.result ? `Outcome for ${travellerName(t)} removed.` : !changed ? `Outcome details updated for ${travellerName(t)}.` : x.result === 'approved' ? `Visa approved for ${travellerName(t)}${x.visaNo ? ` (no. ${x.visaNo})` : ''}${x.validTo ? `, valid until ${fmtD(x.validTo)}` : ''}.` : `Visa refused for ${travellerName(t)}: ${x.reason}`;
  await addVRMessage(id, 'system', '', text);
  await logActivity('visarequest', id, by, text);
  if (notify) notifyVR(id, 'outcome');
  if (all) {
    const approved = r.travellers.filter((y) => outcomes[y.id].result === 'approved').length;
    await addVRMessage(id, 'system', '', `Completed: ${approved} of ${r.travellers.length} visa${r.travellers.length === 1 ? '' : 's'} approved.`);
    await syncLead(id, by, `completed, ${approved} of ${r.travellers.length} approved.`);
  } else if (r.status === 'done') await syncLead(id, by, 'reopened.');
  return toVR(await getVR(id));
}

/* ---------- checklist and internal notes ---------- */
export async function stepVR(id: string, stepId: string, done: boolean, by: string) {
  const r = toVR(await getVR(id));
  const s = r.steps.find((x) => x.id === stepId);
  if (!s) throw new HttpError(404, 'Step not found.');
  const steps = r.steps.map((x) => (x.id === stepId ? { ...x, done, doneAt: done ? iso() : '', doneBy: done ? by : '' } : x));
  await (await db()).collection(VR).updateOne({ _id: new ObjectId(id) }, { $set: { steps: computeSteps(r, steps) } });
  await logActivity('visarequest', id, by, `${done ? 'Done' : 'Not done'}: ${s.title}.`);
  return toVR(await getVR(id));
}
export async function noteVR(id: string, text: string, by: string) {
  await (await db()).collection(VR).updateOne({ _id: new ObjectId(id) }, { $push: { notes: { at: new Date(), by, side: 'staff', text } } } as never);
  return toVR(await getVR(id));
}

/** Steps due within a week (or overdue) for the dashboard follow-ups, for one user: theirs, their role's, and unassigned ones. */
export async function visaFollowUps(me: { sub: string; role: string }, until: string) {
  const d = await db();
  const u = ObjectId.isValid(me.sub) ? await d.collection('users').findOne({ _id: new ObjectId(me.sub) }, { projection: { roleId: 1 } }) : null;
  const rows = await d.collection(VR).find({ status: { $in: ['review', 'info', 'process'] }, steps: { $elemMatch: { done: false, followUp: true, due: { $gt: '', $lte: until } } } }).limit(300).toArray();
  return rows.flatMap((raw) => {
    const r = toVR(raw);
    return r.steps.filter((s) => !s.done && s.followUp && s.due && s.due <= until && (me.role === 'admin' || s.userId === me.sub || (s.roleId && s.roleId === u?.roleId) || (!s.userId && !s.roleId)))
      .map((s) => ({ id: `${r.id}:${s.id}`, title: s.title, customer: `${r.ref} · ${r.contactName}`, date: s.due, note: `${r.productName}${s.userName ? `, ${s.userName}` : ''}`, kind: 'visa' as const, href: `/visas/requests/${r.id}` }));
  });
}
/** Retention: some days after a request closes, its documents are deleted (the visas themselves are kept). */
export async function purgeVisaDocs() {
  const s = await visaSettings();
  const days = s.retentionDays ?? 90;
  if (!days) return 0;
  const before = new Date(Date.now() - days * 864e5);
  const d = await db();
  const { delFiles } = await import('./filestore');
  let n = 0;
  for (const r of await d.collection(VR).find({ status: { $in: ['done', 'cancelled'] }, purgedAt: { $exists: false }, $or: [{ closedAt: { $lte: before } }, { cancelledAt: { $lte: before } }] }).limit(200).toArray()) {
    const docs = (r.docs as { reqKey: string; pathname?: string }[]) ?? [];
    const keep = (x: { reqKey: string }) => x.reqKey === VISA_FILE || x.reqKey === RECEIPT;
    const gone = docs.filter((x) => !keep(x));
    await delFiles(gone.map((x) => x.pathname!).filter(Boolean));
    await d.collection(VR).updateOne({ _id: r._id }, { $set: { docs: docs.filter(keep), purgedAt: new Date() } });
    await logActivity('visarequest', String(r._id), 'Retention', `${gone.length} document(s) deleted ${days} days after closing; visas and receipts kept.`);
    n++;
  }
  return n;
}
