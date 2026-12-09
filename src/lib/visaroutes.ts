/** Visa setup API (/api/visa-setup/…), served by the route files under src/app/api/visa-setup/[a], [a]/[b] and [a]/[b]/[c]. */
import { z } from 'zod';
import { ObjectId } from 'mongodb';
import { db } from '@/lib/db';
import { handle, HttpError, requireUser } from '@/lib/api';
import { audit } from '@/lib/audit';
import { logActivity } from '@/lib/activity';
import { accessFor } from '@/lib/roles';
import { countryName, isCountry, regionOf } from '@/lib/countries';
import { destSchema, groupSchema, productSchema, reqDefSchema, ruleSchema } from '@/lib/visaschemas';
import {
  C, assertGroupUnused, assertReqUnused, buildMatrix, getDest, getProduct, listDests, listGroups, listLibrary, listProducts, listRules,
  oidOf, saveVisaSettings, testEligibility, visaSettings,
} from '@/lib/visadb';
import { exportCatalogue, importCatalogue } from '@/lib/visaxlsx';
import { describePassport, describeResidence, uid, type Rule } from '@/lib/visa';

const now = () => new Date();
const country = z.string().trim().toUpperCase().refine(isCountry, 'Unknown country.');

/** Costs are hidden from roles without access to costs. */
async function maskCost<T extends { cost: number }>(user: { sub: string; role: 'admin' | 'staff' }, p: T): Promise<T> {
  return (await accessFor(user.sub, user.role)).costs ? p : { ...p, cost: 0 };
}
async function keepCost(user: { sub: string; role: 'admin' | 'staff' }, id: string | null, cost: number) {
  if ((await accessFor(user.sub, user.role)).costs) return cost;
  if (!id) return 0;
  return Number((await (await db()).collection(C.products).findOne({ _id: oidOf(id) }, { projection: { cost: 1 } }))?.cost ?? 0);
}
async function destExists(id: string) {
  if (!(await (await db()).collection(C.dests).countDocuments({ _id: oidOf(id) }, { limit: 1 }))) throw new HttpError(400, 'That destination no longer exists.');
}
/** Rules may only name products of their own destination and requirements from the library. */
async function checkRule(r: z.infer<typeof ruleSchema>) {
  await destExists(r.destId);
  const prods = (await listProducts(r.destId)).map((p) => p.id);
  if (r.productIds.some((id) => !prods.includes(id))) throw new HttpError(400, 'A product chosen on this rule belongs to another destination.');
  const groups = (await listGroups()).map((g) => g.id);
  if ([...r.passport.groups, ...r.residence.groups].some((g) => !groups.includes(g))) throw new HttpError(400, 'A country group on this rule no longer exists.');
}

export async function visaGET(req: Request, path: string[]) {
  if (path[0] === 'export') {
    try {
      const user = await requireUser();
      const buf = await exportCatalogue();
      await audit({ kind: 'settings', action: 'Visa catalogue exported', who: user.name, whoId: user.sub });
      return new Response(new Uint8Array(buf), { headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="visa-catalogue-${new Date().toISOString().slice(0, 10)}.xlsx"`, 'Cache-Control': 'no-store',
      } });
    } catch (e) { return handle(async () => { throw e; }); }
  }
  return handle(async () => {
    const user = await requireUser();
    const sp = new URL(req.url).searchParams;
    const [a, id] = path;
    if (a === 'data') {
      const [dests, library, groups, settings] = await Promise.all([listDests(), listLibrary(), listGroups(), visaSettings()]);
      return { dests, library, groups, settings };
    }
    if (a === 'dests' && id) {
      const [dest, products, rules] = await Promise.all([getDest(id), listProducts(id), listRules(id)]);
      return { dest, products: await Promise.all(products.map((p) => maskCost(user, p))), rules };
    }
    if (a === 'products' && id) return maskCost(user, await getProduct(id));
    if (a === 'matrix') {
      const s = await visaSettings();
      const res = sp.get('residence') || s.defaultResidence;
      if (res !== 'same' && !isCountry(res)) throw new HttpError(400, 'Unknown country of residence.');
      return buildMatrix(res);
    }
    throw new HttpError(404, 'Not found.');
  });
}

export async function visaPOST(req: Request, path: string[]) {
  return handle(async () => {
    const user = await requireUser();
    const [a, id, b] = path;
    const d = await db();
    if (a === 'import') {
      const form = await req.formData().catch(() => { throw new HttpError(400, 'Send the file as an upload.'); });
      const f = form.get('file');
      if (!(f instanceof File)) throw new HttpError(400, 'Choose the Excel file to import.');
      if (!/\.xlsx$/i.test(f.name)) throw new HttpError(400, 'Choose an Excel (.xlsx) file, such as one made with Export.');
      const r = await importCatalogue(Buffer.from(await f.arrayBuffer()), user.name);
      await audit({ kind: 'settings', action: 'Visa catalogue imported', who: user.name, whoId: user.sub, detail: `${r.destinations} destinations, ${r.products} products, ${r.rules} rules, ${r.library} requirements, ${r.groups} groups; ${r.problems.length} problems` });
      return r;
    }
    const body = await req.json().catch(() => ({}));
    if (a === 'reqs') {
      const x = reqDefSchema.parse(body);
      if (await d.collection(C.reqs).countDocuments({ name: x.name }, { limit: 1 })) throw new HttpError(409, `“${x.name}” is already in the library.`);
      const r = await d.collection(C.reqs).insertOne({ ...x, createdAt: now(), createdBy: user.name });
      return { id: String(r.insertedId), ...x, used: 0 };
    }
    if (a === 'groups') {
      const x = groupSchema.parse(body);
      if (await d.collection(C.groups).countDocuments({ name: x.name }, { limit: 1 })) throw new HttpError(409, `A group called “${x.name}” already exists.`);
      const r = await d.collection(C.groups).insertOne({ ...x, createdAt: now() });
      await audit({ kind: 'settings', action: 'Country group created', who: user.name, whoId: user.sub, detail: x.name });
      return { id: String(r.insertedId), ...x };
    }
    if (a === 'dests' && !id) {
      const x = destSchema.parse(body);
      if (!x.region) x.region = regionOf(x.country);
      if (await d.collection(C.dests).countDocuments({ country: x.country }, { limit: 1 })) throw new HttpError(409, `${countryName(x.country)} is already a destination.`);
      const r = await d.collection(C.dests).insertOne({ ...x, name: countryName(x.country), createdAt: now(), createdBy: user.name });
      await audit({ kind: 'settings', action: 'Visa destination added', who: user.name, whoId: user.sub, detail: countryName(x.country) });
      return getDest(String(r.insertedId));
    }
    if (a === 'dests' && id && b === 'duplicate') {
      // A new destination with copies of this one's products and rules.
      const to = country.parse(body.country);
      if (await d.collection(C.dests).countDocuments({ country: to }, { limit: 1 })) throw new HttpError(409, `${countryName(to)} is already a destination.`);
      const src = await getDest(id);
      const { id: _x, ...rest } = src; void _x;
      const nd = await d.collection(C.dests).insertOne({ ...rest, country: to, name: countryName(to), region: regionOf(to) || rest.region, createdAt: now(), createdBy: user.name });
      const newId = String(nd.insertedId), map = new Map<string, string>();
      for (const p of await listProducts(id)) {
        const { id: pid, ...pr } = p;
        const ins = await d.collection(C.products).insertOne({ ...pr, destId: newId, createdAt: now(), createdBy: user.name });
        map.set(pid, String(ins.insertedId));
      }
      const rules = await listRules(id);
      if (rules.length) await d.collection(C.rules).insertMany(rules.map(({ id: _r, ...r }) => { void _r; return { ...r, destId: newId, productIds: r.productIds.map((x) => map.get(x) ?? x), createdAt: now() }; }));
      await audit({ kind: 'settings', action: 'Visa destination duplicated', who: user.name, whoId: user.sub, detail: `${src.name} → ${countryName(to)}` });
      return getDest(newId);
    }
    if (a === 'products' && !id) {
      const x = productSchema.parse(body);
      await destExists(x.destId);
      const r = await d.collection(C.products).insertOne({ ...x, cost: await keepCost(user, null, x.cost), createdAt: now(), createdBy: user.name });
      await logActivity('visaproduct', String(r.insertedId), user.name, 'Visa product created.');
      return maskCost(user, await getProduct(String(r.insertedId)));
    }
    if (a === 'products' && id && b === 'duplicate') {
      const src = await getProduct(id);
      const { id: _p, ...rest } = src; void _p;
      const destId = typeof body.destId === 'string' && body.destId ? body.destId : src.destId;
      await destExists(destId);
      const r = await d.collection(C.products).insertOne({ ...rest, destId, name: destId === src.destId ? `${src.name} (copy)` : src.name, active: false, createdAt: now(), createdBy: user.name });
      await logActivity('visaproduct', String(r.insertedId), user.name, `Copied from ${src.name}. Switched off until checked.`);
      return maskCost(user, await getProduct(String(r.insertedId)));
    }
    if (a === 'rules' && !id) {
      const x = ruleSchema.parse(body);
      await checkRule(x);
      const r = await d.collection(C.rules).insertOne({ ...x, createdAt: now(), createdBy: user.name });
      await audit({ kind: 'settings', action: 'Visa rule added', who: user.name, whoId: user.sub, detail: `${(await getDest(x.destId)).name}: ${describePassport(x.passport, await listGroups())}, ${describeResidence(x.residence, await listGroups())} → ${x.result}` });
      return { id: String(r.insertedId), ...x };
    }
    if (a === 'rules' && id === 'many') {
      // One rule added to several destinations at once (all their active products, unless the same names exist).
      const x = ruleSchema.parse({ ...body.rule, destId: body.destIds?.[0] ?? '' });
      const destIds = z.array(z.string()).min(1, 'Choose at least one destination.').max(300).parse(body.destIds);
      const srcNames = x.productIds.length ? (await listProducts(String(body.fromDestId || ''))).filter((p) => x.productIds.includes(p.id)).map((p) => p.name.toLowerCase()) : [];
      let n = 0;
      const skipped: string[] = [];
      for (const dest of destIds) {
        await destExists(dest);
        const prods = await listProducts(dest);
        const productIds = srcNames.length ? prods.filter((p) => srcNames.includes(p.name.toLowerCase())).map((p) => p.id) : [];
        // Named products with no match there: skipped, rather than offering every product of that destination.
        if (srcNames.length && !productIds.length) { skipped.push((await getDest(dest)).name); continue; }
        await d.collection(C.rules).insertOne({ ...x, destId: dest, productIds, createdAt: now(), createdBy: user.name });
        n++;
      }
      await audit({ kind: 'settings', action: 'Visa rule added to several destinations', who: user.name, whoId: user.sub, detail: `${n} destinations${skipped.length ? `; skipped ${skipped.join(', ')}` : ''}` });
      return { added: n, skipped };
    }
    if (a === 'rules' && id === 'copy') {
      const { from, to } = z.object({ from: z.string().min(1), to: z.string().min(1) }).parse(body);
      if (from === to) throw new HttpError(400, 'Choose another destination to copy from.');
      await destExists(from); await destExists(to);
      const [src, toProds, fromProds] = await Promise.all([listRules(from), listProducts(to), listProducts(from)]);
      if (!src.length) throw new HttpError(400, 'That destination has no rules to copy.');
      const nameOf = new Map(fromProds.map((p) => [p.id, p.name.toLowerCase()]));
      let skipped = 0;
      const rows = src.flatMap(({ id: _r, ...r }) => {
        void _r;
        const productIds = r.productIds.map((p) => toProds.find((t) => t.name.toLowerCase() === nameOf.get(p))?.id).filter(Boolean) as string[];
        // A rule naming products that don't exist there is skipped (an empty list would mean every product).
        if (r.productIds.length && !productIds.length) { skipped++; return []; }
        return [{ ...r, destId: to, productIds, createdAt: now(), createdBy: user.name }];
      });
      if (rows.length) await d.collection(C.rules).insertMany(rows);
      await audit({ kind: 'settings', action: 'Visa rules copied', who: user.name, whoId: user.sub, detail: `${rows.length} rules from ${(await getDest(from)).name} to ${(await getDest(to)).name}${skipped ? `; ${skipped} skipped` : ''}` });
      return { copied: rows.length, skipped };
    }
    if (a === 'rules' && id === 'quick') {
      // From a matrix cell: one exact rule for this passport (and residence), created or updated.
      const x = z.object({
        destId: z.string().min(1), passport: country, residence: z.union([z.literal('same'), z.literal('any'), country]),
        productIds: z.array(z.string()).max(100), result: z.enum(['offered', 'notNeeded', 'contact', 'notOffered']),
      }).parse(body);
      await destExists(x.destId);
      const prods = (await listProducts(x.destId)).map((p) => p.id);
      if (x.productIds.some((p) => !prods.includes(p))) throw new HttpError(400, 'A product chosen belongs to another destination.');
      if (x.result === 'offered' && !x.productIds.length) throw new HttpError(400, 'Tick at least one product to offer.');
      const residence = x.residence === 'any' ? { mode: 'any', countries: [], groups: [] } : x.residence === 'same' ? { mode: 'same', countries: [], groups: [] } : { mode: 'list', countries: [x.residence], groups: [] };
      const filter = { destId: x.destId, 'passport.mode': 'list', 'passport.countries': [x.passport], 'passport.groups': [], 'residence.mode': residence.mode, 'residence.countries': residence.countries, 'cond.kind': 'none' };
      const set = { destId: x.destId, passport: { mode: 'list', countries: [x.passport], groups: [] }, residence, cond: { kind: 'none', values: [], num: 0 }, productIds: x.result === 'offered' ? x.productIds : [], result: x.result };
      const ex = await d.collection(C.rules).findOne(filter);
      if (ex) await d.collection(C.rules).updateOne({ _id: ex._id }, { $set: { ...set, updatedAt: now(), updatedBy: user.name } });
      else await d.collection(C.rules).insertOne({ ...set, over: { price: null, childPrice: null, procMin: null, procMax: null, addReqs: [], removeReqs: [] }, note: 'Set from the coverage grid', createdAt: now(), createdBy: user.name });
      await audit({ kind: 'settings', action: 'Visa rule set from the grid', who: user.name, whoId: user.sub, detail: `${(await getDest(x.destId)).name}: ${countryName(x.passport)} passport, residence ${x.residence} → ${x.result}` });
      return { ok: true };
    }
    if (a === 'test') {
      const x = z.object({
        passport: country, residence: country, holds: z.array(z.string()).nullable().default(null), age: z.coerce.number().min(0).max(120).nullable().default(null),
        purpose: z.string().nullable().default(null), permitMonths: z.coerce.number().min(0).max(240).nullable().default(null),
        agencyId: z.string().default(''), travelDate: z.string().default(''),
      }).parse(body);
      return testEligibility(x, { agencyId: x.agencyId || undefined, travelDate: x.travelDate || undefined });
    }
    if (a === 'settings') {
      const x = z.object({ blocked: z.array(country).max(300).optional(), gridPassports: z.array(country).max(300).optional(), defaultResidence: country.optional(), retentionDays: z.coerce.number().int().min(0).max(3650).optional() }).parse(body);
      const before = await visaSettings();
      await saveVisaSettings(x);
      if (x.blocked) {
        const added = x.blocked.filter((c) => !before.blocked.includes(c)), removed = before.blocked.filter((c) => !x.blocked!.includes(c));
        if (added.length || removed.length) await audit({ kind: 'settings', action: 'Passports switched on or off for visas', who: user.name, whoId: user.sub, detail: [added.length ? `off: ${added.map(countryName).join(', ')}` : '', removed.length ? `on: ${removed.map(countryName).join(', ')}` : ''].filter(Boolean).join('; ') });
      }
      return visaSettings();
    }
    throw new HttpError(404, 'Not found.');
  });
}

export async function visaPATCH(req: Request, path: string[]) {
  return handle(async () => {
    const user = await requireUser();
    const [a, id] = path;
    if (!id) throw new HttpError(404, 'Not found.');
    const d = await db();
    const body = await req.json().catch(() => ({}));
    if (a === 'reqs') {
      const x = reqDefSchema.parse(body);
      if (await d.collection(C.reqs).countDocuments({ name: x.name, _id: { $ne: oidOf(id) } }, { limit: 1 })) throw new HttpError(409, `“${x.name}” is already in the library.`);
      const r = await d.collection(C.reqs).updateOne({ _id: oidOf(id) }, { $set: { ...x, updatedAt: now(), updatedBy: user.name } });
      if (!r.matchedCount) throw new HttpError(404, 'Requirement not found.');
      return (await listLibrary()).find((l) => l.id === id);
    }
    if (a === 'groups') {
      const x = groupSchema.parse(body);
      if (await d.collection(C.groups).countDocuments({ name: x.name, _id: { $ne: oidOf(id) } }, { limit: 1 })) throw new HttpError(409, `A group called “${x.name}” already exists.`);
      const r = await d.collection(C.groups).updateOne({ _id: oidOf(id) }, { $set: x });
      if (!r.matchedCount) throw new HttpError(404, 'Group not found.');
      await audit({ kind: 'settings', action: 'Country group changed', who: user.name, whoId: user.sub, detail: `${x.name}: ${x.countries.length} countries` });
      return { id, ...x };
    }
    if (a === 'dests') {
      const cur = await getDest(id);
      const x = destSchema.parse({ ...body, country: cur.country });
      await d.collection(C.dests).updateOne({ _id: oidOf(id) }, { $set: { ...x, updatedAt: now(), updatedBy: user.name } });
      if (cur.active !== x.active) await audit({ kind: 'settings', action: `Visa destination ${x.active ? 'switched on' : 'switched off'}`, who: user.name, whoId: user.sub, detail: cur.name });
      return getDest(id);
    }
    if (a === 'products') {
      const cur = await getProduct(id);
      const x = productSchema.parse({ ...body, destId: cur.destId });
      const cost = await keepCost(user, id, x.cost);
      await d.collection(C.products).updateOne({ _id: oidOf(id) }, { $set: { ...x, cost, updatedAt: now(), updatedBy: user.name } });
      const changes: string[] = [];
      if (cur.price !== x.price) changes.push(`price ${cur.price} → ${x.price}`);
      if (cost !== cur.cost) changes.push('cost changed');
      if (cur.active !== x.active) changes.push(x.active ? 'switched on' : 'switched off');
      if (cur.reqs.length !== x.reqs.length) changes.push(`requirements ${cur.reqs.length} → ${x.reqs.length}`);
      if (cur.conditions.length !== x.conditions.length) changes.push(`conditions ${cur.conditions.length} → ${x.conditions.length}`);
      if (cur.checklist.length !== x.checklist.length) changes.push(`checklist ${cur.checklist.length} → ${x.checklist.length} steps`);
      await logActivity('visaproduct', id, user.name, changes.length ? `Saved: ${changes.join('; ')}.` : 'Saved.');
      return maskCost(user, await getProduct(id));
    }
    if (a === 'rules') {
      const ex = await d.collection(C.rules).findOne({ _id: oidOf(id) });
      if (!ex) throw new HttpError(404, 'Rule not found.');
      const x = ruleSchema.parse({ ...body, destId: ex.destId });
      await checkRule(x);
      await d.collection(C.rules).updateOne({ _id: ex._id }, { $set: { ...x, updatedAt: now(), updatedBy: user.name } });
      const g = await listGroups();
      await audit({ kind: 'settings', action: 'Visa rule changed', who: user.name, whoId: user.sub, detail: `${(await getDest(x.destId)).name}: ${describePassport(ex.passport as Rule['passport'], g)} → ${describePassport(x.passport, g)}; ${ex.result} → ${x.result}` });
      return { id, ...x };
    }
    throw new HttpError(404, 'Not found.');
  });
}

export async function visaDELETE(_req: Request, path: string[]) {
  return handle(async () => {
    const user = await requireUser();
    const [a, id] = path;
    if (!id) throw new HttpError(404, 'Not found.');
    const d = await db();
    if (a === 'reqs') { await assertReqUnused(id); await d.collection(C.reqs).deleteOne({ _id: oidOf(id) }); return { ok: true }; }
    if (a === 'groups') {
      await assertGroupUnused(id);
      const g = await d.collection(C.groups).findOneAndDelete({ _id: oidOf(id) });
      await audit({ kind: 'settings', action: 'Country group deleted', who: user.name, whoId: user.sub, detail: String(g?.name ?? '') });
      return { ok: true };
    }
    if (a === 'dests') {
      const dest = await getDest(id);
      const n = await d.collection(C.products).countDocuments({ destId: id });
      if (n) throw new HttpError(409, `${dest.name} has ${n} visa product${n === 1 ? '' : 's'}. Delete them first, or switch the destination off instead.`);
      await d.collection(C.rules).deleteMany({ destId: id });
      await d.collection(C.dests).deleteOne({ _id: oidOf(id) });
      await audit({ kind: 'settings', action: 'Visa destination deleted', who: user.name, whoId: user.sub, detail: dest.name });
      return { ok: true };
    }
    if (a === 'products') {
      const p = await getProduct(id);
      // Requests will point at products; once they exist (11.1) a used product can only be switched off.
      if (await d.collection('visaRequests').countDocuments({ productId: id }, { limit: 1 })) throw new HttpError(409, 'This product has requests. Switch it off instead of deleting it.');
      await d.collection(C.products).deleteOne({ _id: oidOf(id) });
      // A rule that offered only this product goes too: left empty, it would offer every product of the destination.
      const gone = await d.collection(C.rules).deleteMany({ destId: p.destId, productIds: [id] });
      await d.collection(C.rules).updateMany({ destId: p.destId }, { $pull: { productIds: id } } as never);
      await audit({ kind: 'settings', action: 'Visa product deleted', who: user.name, whoId: user.sub, detail: `${p.name}${gone.deletedCount ? `; ${gone.deletedCount} rule(s) that offered only it removed` : ''}` });
      return { ok: true };
    }
    if (a === 'rules') {
      const r = await d.collection(C.rules).findOneAndDelete({ _id: oidOf(id) });
      if (!r) throw new HttpError(404, 'Rule not found.');
      await audit({ kind: 'settings', action: 'Visa rule deleted', who: user.name, whoId: user.sub, detail: `${r.result}` });
      return { ok: true };
    }
    throw new HttpError(404, 'Not found.');
  });
}
void ObjectId; void uid;
