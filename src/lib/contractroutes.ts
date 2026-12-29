import { z } from 'zod';
import { HttpError, handle, requireUser } from './api';
import { getSession } from './auth';
import { accessFor } from './roles';
import { CHANNEL } from './constants';
import { getPricing } from './bookings';
import { markupFor, priceLine, type PriceQuery } from './contracts';
import {
  addContractDoc, contractDoc, contractsFor, copyContract, createContract, deleteContract, exportContract, getAgreement, getContract,
  importContract, listContracts, listTiers, removeContractDoc, saveAgreement, saveTiers, termsFor, updateContract, usedBy,
} from './contractsdb';

const qSchema = z.object({
  lineId: z.string().max(40).default(''), from: z.string().default(''), to: z.string().default(''),
  adults: z.coerce.number().int().min(0).max(99).default(2), childAges: z.array(z.coerce.number().min(0).max(17.99)).max(20).default([]),
  units: z.coerce.number().int().min(1).max(99).default(1), supplementIds: z.array(z.string().max(40)).max(50).default([]),
  fxRate: z.coerce.number().positive().optional(),
});
const today = () => new Date().toISOString().slice(0, 10);
async function needCosts() {
  const s = await getSession();
  const a = s ? await accessFor(s.sub, s.role) : null;
  if (!a?.costs) throw new HttpError(403, 'Contract prices are costs: your role doesn’t show costs.');
}
async function fileOut(model: 'contracts' | 'agreements', key: string, docId: string, req: Request) {
  const d = await contractDoc(model, key, docId);
  const { fileResponse } = await import('./filestore');
  return fileResponse(d.pathname, d.name, d.type, new URL(req.url).searchParams.get('dl') === '1');
}
const readForm = async (req: Request) => (await import('./attachments')).readForm(req);

/** A client's price for a net cost, from their agreement (tier, rules) or the channel default. */
async function priceFor(contactType: string, contactId: string) {
  const pricing = await getPricing();
  const ch = CHANNEL[contactType] ?? 'B2C';
  const terms = contactId ? await termsFor(contactId) : null;
  return { terms, dflt: { markup: pricing[ch], markupType: pricing.modes?.[ch] ?? 'percent' }, pub: { markup: pricing.B2C, markupType: pricing.modes?.B2C ?? 'percent' } };
}

/* /api/contracts and /api/contracts/... */
export async function contractsGET(req: Request, path: string[]) {
  const [a, b, c] = path;
  if (!a) return handle(async () => { await requireUser(); const q = new URL(req.url).searchParams; return listContracts({ status: q.get('status') ?? '', providerId: q.get('providerId') ?? '', q: q.get('q') ?? '' }); });
  if (a === 'tiers') return handle(async () => { await requireUser(); return listTiers(); });
  if (a === 'commissions') return handle(async () => { await requireUser(); const c = await import('./commissions'); const id = new URL(req.url).searchParams.get('contactId') ?? ''; return { rows: await c.listCommissions(id), payouts: await c.listPayouts(id) }; });
  if (a === 'agreements' && b && c === 'docs' && path[3]) { try { await requireUser(); return await fileOut('agreements', b, path[3], req); } catch (e) { return handle(async () => { throw e; }); } }
  if (a === 'agreements' && b) return handle(async () => { await requireUser(); return { agreement: await getAgreement(b), tiers: await listTiers() }; });
  if (b === 'export') { try { await requireUser(); const x = await exportContract(a); return new Response(new Uint8Array(x.buf), { headers: { 'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'content-disposition': `attachment; filename="${x.name}"` } }); } catch (e) { return handle(async () => { throw e; }); } }
  if (b === 'docs' && c) { try { await requireUser(); return await fileOut('contracts', a, c, req); } catch (e) { return handle(async () => { throw e; }); } }
  return handle(async () => { await requireUser(); return { contract: await getContract(a), bookings: await usedBy(a) }; });
}
export async function contractsPOST(req: Request, path: string[]) {
  const [a, b] = path;
  return handle(async () => {
    const user = await requireUser();
    if (!a) return createContract(await req.json(), user.name);
    if (a === 'commissions' && b === 'pay') return (await import('./commissions')).payCommissions(await req.json(), user.name);
    if (a === 'check') {
      // The rate checker: every active contract line matching, priced for these dates and travellers, with a client's price.
      const body = await req.json();
      const q = qSchema.parse(body);
      const f = z.object({ type: z.string().max(20).default(''), providerId: z.string().max(40).default(''), text: z.string().max(100).default(''), contactId: z.string().max(40).default(''), contactType: z.string().max(20).default('agency') }).parse(body);
      const { terms, dflt, pub } = await priceFor(f.contactType, f.contactId);
      const out = [];
      for (const ct of await contractsFor(f)) for (const l of ct.lines) {
        const r = priceLine(ct, { ...q, lineId: l.id, bookingDate: today() } as PriceQuery);
        const m = markupFor(terms, dflt, { type: l.type, supplierId: ct.providerId }, pub);
        const sellP = m.markupType === 'amount' ? r.costUSD + m.markup : r.costUSD * (1 + m.markup / 100);
        out.push({ commission: Math.round(sellP * m.commissionPct) / 100, contractId: ct.id, ref: ct.ref, contract: ct.name, provider: ct.providerName, destination: ct.destination, lineId: l.id, line: l.name, meal: l.meal, per: l.per, ...r, markup: m, price: Math.round(sellP * 100) / 100 });
      }
      return out.sort((x, y) => Number(y.ok) - Number(x.ok) || x.costUSD - y.costUSD);
    }
    if (a === 'agreements' && b && path[2] === 'docs') { await addContractDoc('agreements', b, await readForm(req), user.name); return { agreement: await getAgreement(b), tiers: await listTiers() }; }
    if (b === 'copy') return copyContract(a, await req.json(), user.name);
    if (b === 'import') return importContract(a, await readForm(req), user.name);
    if (b === 'docs') { await addContractDoc('contracts', a, await readForm(req), user.name); return getContract(a); }
    if (b === 'price') { const c = await getContract(a); return priceLine(c, { ...qSchema.parse(await req.json()), bookingDate: today() } as PriceQuery); }
    throw new HttpError(404, 'Not found.');
  });
}
export async function contractsPATCH(req: Request, path: string[]) {
  const [a, b] = path;
  return handle(async () => {
    const user = await requireUser();
    if (a === 'tiers') return saveTiers(await req.json(), user.name);
    if (a === 'agreements' && b) return { agreement: await saveAgreement(b, await req.json(), user.name), tiers: await listTiers() };
    if (a && !b) return updateContract(a, await req.json(), user.name);
    throw new HttpError(404, 'Not found.');
  });
}
export async function contractsDELETE(_req: Request, path: string[]) {
  const [a, b, c, d] = path;
  return handle(async () => {
    const user = await requireUser();
    if (a === 'commissions' && b === 'payouts' && c) { await (await import('./commissions')).cancelPayout(c, user.name); return { ok: true }; }
    if (a === 'agreements' && b && c === 'docs' && d) { await removeContractDoc('agreements', b, d, user.name); return { agreement: await getAgreement(b), tiers: await listTiers() }; }
    if (b === 'docs' && c) { await removeContractDoc('contracts', a, c, user.name); return getContract(a); }
    if (a && !b) { await deleteContract(a, user.name); return { ok: true }; }
    throw new HttpError(404, 'Not found.');
  });
}

/* /api/bookings/terms and /api/bookings/contracts: what the booking form needs (Bookings rights, costs required for contracts). */
export async function bookingTermsGET(req: Request) {
  return handle(async () => {
    await requireUser();
    return termsFor(new URL(req.url).searchParams.get('contactId') ?? '');
  });
}
export async function bookingContractsGET() {
  return handle(async () => {
    await requireUser();
    await needCosts();
    return (await contractsFor({})).map((c) => ({
      id: c.id, ref: c.ref, name: c.name, providerId: c.providerId, providerName: c.providerName, destination: c.destination, currency: c.currency, fxRate: c.fxRate,
      lines: c.lines.map((l) => ({ id: l.id, type: l.type, name: l.name, meal: l.meal, per: l.per, supplements: l.supplements.map((s) => ({ id: s.id, name: s.name, amount: s.amount, per: s.per, mandatory: s.mandatory })) })),
    }));
  });
}
export async function bookingContractsPOST(req: Request) {
  return handle(async () => {
    await requireUser();
    await needCosts();
    const body = await req.json();
    const cid = z.string().min(1, 'Choose a contract.').max(40).parse(body.contractId);
    const c = await getContract(cid);
    const r = priceLine(c, { ...qSchema.parse(body), bookingDate: today() } as PriceQuery);
    return { ...r, contract: { id: c.id, ref: c.ref, version: c.version, name: c.name, providerId: c.providerId } };
  });
}
