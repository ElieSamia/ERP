import { z } from 'zod';
import { ObjectId } from 'mongodb';
import { db } from './db';
import { handle, HttpError, requireUser } from './api';
import { requirePortal } from './portal';
import { visaPerms } from './constants';
import { getProduct, listLibrary } from './visadb';
import {
  VR, addVRDoc, addVRMessage, fileAttachments, messageFiles, vrDetails, whoFor, approvalSchema, canEditVR, canSeeVR, cancelVR, checkVR, createSchema, createVR, decideVR, editSchema, editVR, eligible,
  forPortal, getApproval, getVR, leadNote, notifyVR, openVRDoc, portalVisaList, removeVRDoc, setApproval, startSchema, submitSchema, submitVR, toVR, type PortalWho,
} from './visareq';
import type { VisaRequest } from './visa';

/**
 * Visa request API. Staff: /api/visas/… (role area “Visa requests”). Portal: /api/portal/visas/… (the signed-in
 * agency's own requests). Served by route files under [a], [a]/[b] and [a]/[b]/[c].
 */
/** Who a message can go to: the client (agency, corporate or individual) and each traveller, with the email and phone on file. */
export type Reach = { client: { name: string; kind: string; email: string; phone: string; portal: number }; travellers: { id: string; name: string; email: string; phone: string }[] };
async function reachOf(r: VisaRequest, forms: Record<string, import('./visa').FormItem[]>): Promise<Reach> {
  const d = await db();
  const c = ObjectId.isValid(r.contactId) ? await d.collection('contacts').findOne({ _id: new ObjectId(r.contactId) }, { projection: { name: 1, type: 1, email: 1, phone: 1 } }) : null;
  const portalUsers = r.contactType === 'customer' ? 0 : await d.collection('portalUsers').countDocuments({ contactId: r.contactId, active: { $ne: false }, passwordHash: { $type: 'string' } });
  const { answerOf, travellerName } = await import('./visa');
  return {
    client: { name: r.contactName, kind: r.contactType, email: String(c?.email ?? ''), phone: String(c?.phone ?? ''), portal: portalUsers },
    travellers: r.travellers.map((t) => {
      const items = forms[t.id] ?? [];
      const val = (f: string) => { const it = items.find((i) => i.def.profileField === f); return it ? answerOf(it, t, r).trim() : ''; };
      return { id: t.id, name: travellerName(t), email: val('email'), phone: val('phone') };
    }),
  };
}

export const sendSchema = z.object({
  to: z.enum(['client', 'travellers']).default('client'), travellerIds: z.array(z.string().max(40)).max(50).default([]),
  email: z.boolean().default(true), whatsapp: z.boolean().default(false),
});
type SendOpts = z.infer<typeof sendSchema>;
export type WaLink = { name: string; url: string; sent: boolean };
/** “the agency · email, WhatsApp”: shown on the message so everyone knows who got it and how. */
function toLabel(r: VisaRequest, reach: Reach, o: SendOpts) {
  const who = o.to === 'client' ? (r.contactType === 'customer' ? 'the customer' : r.contactType === 'corporate' ? 'the company' : 'the agency')
    : reach.travellers.filter((t) => o.travellerIds.includes(t.id)).map((t) => t.name).join(', ') || 'the travellers';
  const how = [o.email && (o.to === 'client' && r.contactType !== 'customer' ? 'portal and email' : 'email'), o.whatsapp && 'WhatsApp'].filter(Boolean).join(', ');
  return `${who}${how ? ` · ${how}` : ''}`;
}
/**
 * Sends a message our team wrote: to the client (agency, corporate or individual) or to chosen travellers, by email,
 * by WhatsApp, or both. WhatsApp goes from the ERP when connected and the person wrote in the last 24 hours;
 * otherwise each recipient gets a link that opens WhatsApp with the message written.
 */
async function deliver(id: string, text: string, o: SendOpts, by: string, ev: 'staff-message' | 'info-needed', fileIds: string[] = []) {
  const r = toVR(await getVR(id));
  const reach = await reachOf(r, (await checkVR(r)).forms);
  const wa: WaLink[] = [];
  const { waNumber, waReady, sendText } = await import('./whatsapp');
  const ready = await waReady();
  const waTo = async (name: string, raw: string) => {
    const phone = waNumber(raw);
    if (phone && ready) { try { await sendText(phone, text, by); wa.push({ name, url: '', sent: true }); return; } catch { /* outside the 24-hour window */ } }
    wa.push({ name, url: `https://wa.me/${phone}?text=${encodeURIComponent(text)}`, sent: false });
  };
  const { appUrl, layout, mailReady, sendMail } = await import('./mail');
  let atts: Awaited<ReturnType<typeof fileAttachments>> | null = null;
  const mail = async (to: string, name: string) => {
    if (!to || !(await mailReady())) return;
    const m = await layout({ heading: `About your visa request ${r.ref}`, details: vrDetails(r), paragraphs: [`Hello ${name.split(' ')[0]},`, ...text.split('\n')] });
    await sendMail({ to, subject: `${r.ref} · ${whoFor(r)}: ${r.productName}`, ...m, kind: `visa-${ev}`, ref: { model: 'visarequest', id }, attachments: fileIds.length ? (atts ??= await fileAttachments(id, fileIds)) : undefined });
  };
  if (o.to === 'client') {
    if (o.email) {
      if (r.contactType !== 'customer' && reach.client.portal) notifyVR(id, ev);
      else if (r.contactType === 'customer') notifyVR(id, ev);
      else await mail(reach.client.email, reach.client.name);
    }
    if (o.whatsapp) await waTo(reach.client.name, reach.client.phone);
  } else {
    const ts = reach.travellers.filter((t) => o.travellerIds.includes(t.id));
    if (!ts.length) throw new HttpError(400, 'Choose at least one traveller.');
    for (const t of ts) {
      if (o.email) { if (!t.email) throw new HttpError(400, `${t.name} gave no email on the request.`); await mail(t.email, t.name); }
      if (o.whatsapp) { if (!t.phone) throw new HttpError(400, `${t.name} gave no phone number on the request.`); await waTo(t.name, t.phone); }
    }
  }
  void appUrl;
  return { wa, label: toLabel(r, reach, o) };
}
const DESK = ['checklist', 'accept', 'assign', 'review', 'ask', 'resubmit', 'embassy', 'outcome', 'step', 'note'];
const msgSchema = z.object({ text: z.string().trim().min(1, 'Write a message.').max(4000) });

/** Everything the request page needs: the request, what's missing, the price, and the requirements to show. */
export async function detail(r0: VisaRequest, portal = false) {
  const r = portal ? forPortal(r0) : r0;
  const [check, lib, p, approval] = await Promise.all([checkVR(r), listLibrary(), getProduct(r.productId).catch(() => null), getApproval(r.contactId)]);
  let suppliers: { id: string; name: string }[] = [];
  let reach: Reach | null = null;
  if (!portal) {
    const { listSuppliers } = await import('./bookings');
    suppliers = (await listSuppliers()).map((x) => ({ id: x.id, name: x.name }));
    reach = await reachOf(r, check.forms);
  }
  const users = portal ? [] : (await (await db()).collection('users').find({ active: true }, { projection: { name: 1 } }).sort({ name: 1 }).toArray()).map((u) => ({ id: String(u._id), name: String(u.name) }));
  const used = new Set([...Object.values(check.reqsFor).flat(), ...check.baseReqs].map((x) => x.reqId).filter(Boolean));
  return {
    request: r, users, suppliers, reach, problems: check.problems, price: check.price, reqsFor: check.reqsFor, baseReqs: check.baseReqs, approval,
    library: lib.filter((l) => used.has(l.id)),
    product: p ? { applyName: portal ? '' : p.applyName, applyUrl: portal ? '' : p.applyUrl, applyVia: p.applyVia, name: p.name, type: p.type, instructions: p.instructions, expressOn: p.expressOn, expressFee: p.expressFee, expressHours: p.expressHours, stayDays: p.stayDays, passportMonths: p.passportMonths, procMin: p.procMin, procMax: p.procMax, conditions: p.conditions, price: p.price } : null,
  };
}

/* ---------------- staff ---------------- */
export async function staffGET(req: Request, path: string[]) {
  const [a, id, docId] = path;
  if (a === 'files' && id && docId) {
    try { await requireUser(); return await openVRDoc(id, docId, new URL(req.url).searchParams.get('dl') === '1'); }
    catch (e) { return handle(async () => { throw e; }); }
  }
  if (a === 'export') {
    try {
      await requireUser();
      const { dashboard, channelOf, CHANNELS } = await import('./visadash');
      const sp = Object.fromEntries(new URL(req.url).searchParams.entries());
      const { rows } = await dashboard(sp);
      const ExcelJS = (await import('exceljs')).default;
      const wb = new ExcelJS.Workbook();
      const ws = wb.addWorksheet('Visa requests', { views: [{ state: 'frozen', ySplit: 1 }] });
      ws.columns = [['Ref', 11], ['Client', 26], ['Client type', 12], ['Channel', 22], ['Destination', 18], ['Visa', 28], ['Passport', 14], ['Residence', 14], ['Travellers', 34], ['Passport numbers', 22], ['Travel date', 12], ['Return date', 12], ['Express', 8], ['Total USD', 11], ['Status', 22], ['Created', 18], ['Sent', 18], ['Opportunity', 11], ['Prepared by', 18], ['Assigned to', 18], ['Embassy ref', 16], ['Decision expected', 14], ['Outcomes', 40], ['Booking', 11]].map(([header, width]) => ({ header: String(header), width: Number(width) }));
      ws.getRow(1).font = { bold: true };
      const { countryName } = await import('./countries');
      const { travellerName, statusText } = await import('./visa');
      for (const r of rows) ws.addRow([r.ref, r.contactName, r.contactType === 'customer' ? 'Individual' : r.contactType, CHANNELS.find(([k]) => k === channelOf(r))?.[1], r.destName, r.productName, countryName(r.passport), countryName(r.residence),
        r.travellers.map(travellerName).join(', '), r.travellers.map((t) => t.passportNumber).join(', '), r.travelDate, r.returnDate, r.express ? 'yes' : '', r.price?.total ?? '', statusText(r), r.createdAt.slice(0, 16).replace('T', ' '), r.submittedAt ? r.submittedAt.slice(0, 16).replace('T', ' ') : '', r.leadRef, r.createdBy, r.assignedName, r.embassy.appRef, r.embassy.expectedDate, r.travellers.filter((t) => r.outcomes[t.id]).map((t) => `${travellerName(t)}: ${r.outcomes[t.id].result}`).join('; '), r.bookingRef]);
      return new Response(new Uint8Array(await wb.xlsx.writeBuffer()), { headers: { 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': `attachment; filename="visa-requests-${new Date().toISOString().slice(0, 10)}.xlsx"`, 'Cache-Control': 'no-store' } });
    } catch (e) { return handle(async () => { throw e; }); }
  }
  return handle(async () => {
    await requireUser();
    if (a === 'requests' && !id) {
      const sp = new URL(req.url).searchParams;
      const f: Record<string, unknown> = {};
      if (sp.get('status')) f.status = sp.get('status');
      if (sp.get('contactId')) f.contactId = sp.get('contactId');
      return (await (await db()).collection(VR).find(f).sort({ createdAt: -1 }).limit(500).toArray()).map(toVR);
    }
    if (a === 'requests' && id) return detail(toVR(await getVR(id)));
    if (a === 'approval' && id) return getApproval(id);
    throw new HttpError(404, 'Not found.');
  });
}
/** The client of a request: an agency or corporate account (B2B), or an individual customer (B2C). */
async function clientOf(contactId: unknown, b2bOnly = false) {
  if (typeof contactId !== 'string' || !ObjectId.isValid(contactId)) throw new HttpError(400, 'Choose the client.');
  const c = await (await db()).collection('contacts').findOne({ _id: new ObjectId(contactId) }, { projection: { type: 1 } });
  const okTypes = b2bOnly ? ['agency', 'corporate'] : ['agency', 'corporate', 'customer'];
  if (!c || !okTypes.includes(String(c.type))) throw new HttpError(400, b2bOnly ? 'Choose an agency or corporate account.' : 'Choose a customer, agency or corporate account (not a supplier).');
  return contactId;
}
export async function staffPOST(req: Request, path: string[]) {
  return handle(async () => {
    const user = await requireUser();
    const [a, id, b] = path;
    if (a === 'requests' && id && b === 'files') {
      const { readForm } = await import('./attachments');
      return detail(await addVRDoc(id, await readForm(req), user.name, false));
    }
    if (a === 'requests' && id && b === 'receipt') {
      const { readForm } = await import('./attachments');
      const { addReceipt } = await import('./visadesk');
      return detail(await addReceipt(id, await readForm(req), user.name));
    }
    if (a === 'requests' && id && b === 'visa-file') {
      const { readForm } = await import('./attachments');
      const { addVisaFile } = await import('./visadesk');
      return detail(await addVisaFile(id, await readForm(req), user.name));
    }
    let form: FormData | null = null;
    if (b === 'message' && (req.headers.get('content-type') ?? '').includes('multipart/form-data')) { const { readForm } = await import('./attachments'); form = await readForm(req); }
    const body = form ? { text: String(form.get('text') ?? '').trim() || (form.getAll('file').some((f) => f instanceof File && f.size) ? 'Files attached.' : ''), send: JSON.parse(String(form.get('send') || '{}')) } : await req.json().catch(() => ({}));
    if (a === 'requests' && id && b && DESK.includes(b)) {
      const k = await import('./visadesk');
      if (b === 'accept') return detail(await k.acceptVR(id, user, k.acceptSchema.parse(body)));
      if (b === 'assign') return detail(await k.assignVR(id, String(body.userId ?? ''), user.name));
      if (b === 'review') return detail(await k.reviewItem(id, k.reviewSchema.parse(body)));
      if (b === 'ask') {
        const o = sendSchema.parse(body.send ?? {});
        if (!o.email && !o.whatsapp) throw new HttpError(400, 'Choose email, WhatsApp or both.');
        const pre = toVR(await getVR(id));
        const label = toLabel(pre, await reachOf(pre, (await checkVR(pre)).forms), o);
        const out = await k.askVR(id, String(body.text ?? ''), user.name, label, false);
        const sent = await deliver(id, out.messages.filter((m) => m.side === 'staff').at(-1)?.text ?? '', o, user.name, 'info-needed');
        return { ...(await detail(toVR(await getVR(id)))), wa: sent.wa };
      }
      if (b === 'checklist') return detail(await k.addChecklist(id, user.name));
      if (b === 'resubmit') return detail(await k.resubmitVR(id, user.name, 'staff'));
      if (b === 'embassy') return detail(await k.embassyVR(id, k.embassySchema.parse(body), user.name));
      if (b === 'outcome') return detail(await k.outcomeVR(id, k.outcomeSchema.parse(body), user.name));
      if (b === 'step') return detail(await k.stepVR(id, String(body.stepId ?? ''), !!body.done, user.name));
      if (b === 'note') { const { text } = msgSchema.parse(body); return detail(await k.noteVR(id, text, user.name)); }
    }
    if (a === 'eligible') return eligible(await clientOf(body.contactId), startSchema.parse(body));
    if (a === 'requests' && !id) {
      const contactId = await clientOf(body.contactId);
      return { id: await createVR(contactId, createSchema.parse(body), { source: 'staff', id: '', name: user.name }) };
    }
    if (a === 'requests' && id && b === 'submit') return detail(await submitVR(id, { kind: 'staff', name: user.name }, submitSchema.parse(body)));
    if (a === 'requests' && id && b === 'cancel') return detail(await cancelVR(id, user.name, 'staff'));
    if (a === 'requests' && id && b === 'message') {
      const { text } = msgSchema.parse(body);
      const o = sendSchema.parse(body.send ?? {});
      if (!o.email && !o.whatsapp) throw new HttpError(400, 'Choose email, WhatsApp or both.');
      await getVR(id);
      const files = form ? await messageFiles(id, form, user.name, false) : [];
      const sent = await deliver(id, text, o, user.name, 'staff-message', files.map((f) => f.id));
      await addVRMessage(id, 'staff', user.name, text, sent.label, files);
      leadNote(id, user.name, `message to ${sent.label}: ${text.slice(0, 300)}`);
      return { ...(await detail(toVR(await getVR(id)))), wa: sent.wa };
    }
    throw new HttpError(404, 'Not found.');
  });
}
export async function staffPATCH(req: Request, path: string[]) {
  return handle(async () => {
    const user = await requireUser();
    const [a, id] = path;
    const body = await req.json().catch(() => ({}));
    if (a === 'requests' && id) return detail(await editVR(id, editSchema.parse(body), user.name));
    if (a === 'approval' && id) return setApproval(await clientOf(id, true), approvalSchema.parse(body), user.name);
    throw new HttpError(404, 'Not found.');
  });
}
export async function staffDELETE(_req: Request, path: string[]) {
  return handle(async () => {
    const user = await requireUser();
    const [a, id, docId] = path;
    if (a === 'files' && id && docId) return detail(await removeVRDoc(id, docId));
    if (a === 'receipts' && id && docId) { const { removeReceipt } = await import('./visadesk'); return detail(await removeReceipt(id, docId, user.name)); }
    throw new HttpError(404, 'Not found.');
  });
}

/* ---------------- portal ---------------- */
const pdetail = (r: VisaRequest) => detail(r, true);
async function who(): Promise<PortalWho> {
  const ctx = await requirePortal();
  if (ctx.side !== 'customer' || visaPerms(ctx.perms).visas === 'none') throw new HttpError(403, 'Your access doesn’t include visa requests. Ask your account admin.');
  return { userId: ctx.userId, name: ctx.name, contactId: ctx.contactId, contactName: ctx.contactName, perms: ctx.perms };
}
async function mine(w: PortalWho, id: string, edit = false) {
  const r = toVR(await getVR(id));
  if (!canSeeVR(w, r)) throw new HttpError(404, 'Visa request not found.');
  if (edit && !canEditVR(w, r)) throw new HttpError(409, r.status === 'draft' ? 'Your access doesn’t include changing visa requests.' : 'Only a draft can be changed.');
  return r;
}
export async function portalGET(req: Request, path: string[]) {
  const [a, id, docId] = path;
  if (a === 'files' && id && docId) {
    try { const w = await who(); await mine(w, id); return await openVRDoc(id, docId, new URL(req.url).searchParams.get('dl') === '1', true); }
    catch (e) { return handle(async () => { throw e; }); }
  }
  return handle(async () => {
    const w = await who();
    if (a === 'requests' && !id) return portalVisaList(w);
    if (a === 'requests' && id) return pdetail(await mine(w, id));
    if (a === 'approval') return getApproval(w.contactId);
    throw new HttpError(404, 'Not found.');
  });
}
export async function portalPOST(req: Request, path: string[]) {
  return handle(async () => {
    const w = await who();
    const [a, id, b] = path;
    const create = visaPerms(w.perms).visas === 'create';
    if (a === 'requests' && id && b === 'files') {
      await mine(w, id, true);
      const { readForm } = await import('./attachments');
      return pdetail(await addVRDoc(id, await readForm(req), w.name, true));
    }
    if (a === 'requests' && id && b === 'message' && (req.headers.get('content-type') ?? '').includes('multipart/form-data')) {
      const r = await mine(w, id);
      if (r.status === 'info' && String((await req.clone().formData()).get('item') || '')) await mine(w, id, true);
      const { readForm } = await import('./attachments');
      const form = await readForm(req);
      const text = String(form.get('text') ?? '').trim();
      const files = await messageFiles(id, form, w.name, true);
      if (!text && !files.length) throw new HttpError(400, 'Write a message or attach a file.');
      await addVRMessage(id, 'customer', w.name, text || 'Files attached.', '', files);
      notifyVR(id, 'customer-message');
      leadNote(id, `${w.name}, ${w.contactName}`, `message from the agency${files.length ? ` with ${files.length} file(s)` : ''}: ${(text || '').slice(0, 300)}`);
      return pdetail(toVR(await getVR(id)));
    }
    const body = await req.json().catch(() => ({}));
    if (a === 'eligible') { if (!create) throw new HttpError(403, 'Your access doesn’t include sending visa requests.'); return eligible(w.contactId, startSchema.parse(body)); }
    if (a === 'requests' && !id) {
      if (!create) throw new HttpError(403, 'Your access doesn’t include sending visa requests.');
      return { id: await createVR(w.contactId, createSchema.parse(body), { source: 'portal', id: w.userId, name: w.name }) };
    }
    if (a === 'requests' && id && b === 'submit') { await mine(w, id, true); return pdetail(await submitVR(id, { kind: 'portal', who: w }, { reason: '' })); }
    if (a === 'requests' && id && b === 'resubmit') { await mine(w, id, true); const { resubmitVR } = await import('./visadesk'); return pdetail(await resubmitVR(id, `${w.name}, ${w.contactName}`, 'customer')); }
    if (a === 'requests' && id && (b === 'approve' || b === 'reject')) { await mine(w, id); return pdetail(await decideVR(id, w, b === 'approve', String(body.reason ?? ''))); }
    if (a === 'requests' && id && b === 'cancel') {
      const r = await mine(w, id);
      if (!create || (r.createdById !== w.userId && w.perms.scope !== 'account' && visaPerms(w.perms).approve !== 'yes')) throw new HttpError(403, 'Your access doesn’t include cancelling this request.');
      return pdetail(await cancelVR(id, w.name, 'customer'));
    }
    if (a === 'requests' && id && b === 'message') {
      await mine(w, id);
      const { text } = msgSchema.parse(body);
      await addVRMessage(id, 'customer', w.name, text);
      notifyVR(id, 'customer-message');
      leadNote(id, `${w.name}, ${w.contactName}`, `message from the agency: ${text.slice(0, 300)}`);
      return pdetail(toVR(await getVR(id)));
    }
    if (a === 'approval') {
      const { getPortalCtx } = await import('./portal');
      const ctx = await getPortalCtx();
      if (ctx?.perms.manageUsers !== 'yes') throw new HttpError(403, 'Only your account admin can change this.');
      return setApproval(w.contactId, approvalSchema.parse(body), `${w.name}, ${w.contactName}`);
    }
    throw new HttpError(404, 'Not found.');
  });
}
export async function portalPATCH(req: Request, path: string[]) {
  return handle(async () => {
    const w = await who();
    const [a, id] = path;
    if (a === 'requests' && id) { await mine(w, id, true); return pdetail(await editVR(id, editSchema.parse(await req.json().catch(() => ({}))), w.name)); }
    throw new HttpError(404, 'Not found.');
  });
}
export async function portalDELETE(_req: Request, path: string[]) {
  return handle(async () => {
    const w = await who();
    const [a, id, docId] = path;
    if (a === 'files' && id && docId) { await mine(w, id, true); return pdetail(await removeVRDoc(id, docId, true)); }
    throw new HttpError(404, 'Not found.');
  });
}


export type VRDetail = Awaited<ReturnType<typeof detail>>;
