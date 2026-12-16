import { ObjectId } from 'mongodb';
import type { Worksheet } from 'exceljs';
import { db } from './db';
import { HttpError } from './api';
import { countryName, isCountry, regionOf } from './countries';
import { C, ensureVisaSeed, listDests, listGroups, listLibrary, listProducts, listRules } from './visadb';
import { reqDefSchema, ruleSchema, productSchema, destSchema, groupSchema } from './visaschemas';
import { APPLY_VIA, EMPTY_REQ, PURPOSES, REQ_KINDS, RESULTS, RULE_CONDS, VISA_TYPES, uid, type Group, type ProductReq } from './visa';

/**
 * The whole visa catalogue as one Excel workbook, and back: Groups, Library, Destinations, Products, Rules.
 * Import updates by name (groups, library), country code (destinations) and destination + name (products); the
 * rules of every destination named on the Rules sheet are replaced by the sheet's rules. Conditions and checklists
 * aren't in the workbook: existing ones are kept.
 */
const label = (l: readonly (readonly [string, string])[], k: string) => l.find(([x]) => x === k)?.[1] ?? k;
const keyOf = (l: readonly (readonly [string, string])[], v: string) => {
  const s = v.trim().toLowerCase();
  return l.find(([k, n]) => k.toLowerCase() === s || n.toLowerCase() === s)?.[0];
};
const VIA_LIST: [string, string][] = [['auto', 'By visa type'], ...APPLY_VIA];
/** Suppliers (and agencies that also supply), by name, for the products' Supplier column. */
async function supplierList() {
  return (await (await db()).collection('contacts').find({ $or: [{ type: 'supplier' }, { alsoSupplier: true }] }, { projection: { name: 1 } }).toArray()).map((c) => ({ id: String(c._id), name: String(c.name ?? '') }));
}
const yes = (v: string) => /^(y|yes|true|1|on)$/i.test(v.trim());

function setText(s: { mode: string; countries: string[]; groups: string[] }, groups: Group[], allWord: string) {
  const list = [...s.groups.map((g) => groups.find((x) => x.id === g)?.name ?? ''), ...s.countries].filter(Boolean).join(', ');
  if (s.mode === 'all' || s.mode === 'any') return allWord;
  if (s.mode === 'same') return 'same';
  return s.mode === 'allExcept' ? `all except ${list}` : list;
}
function parseList(v: string, groups: Group[]) {
  const countries: string[] = [], gs: string[] = [], bad: string[] = [];
  for (const t of v.split(/[,;]/).map((x) => x.trim()).filter(Boolean)) {
    const g = groups.find((x) => x.name.toLowerCase() === t.toLowerCase());
    if (g) gs.push(g.id);
    else if (isCountry(t.toUpperCase())) countries.push(t.toUpperCase());
    else bad.push(t);
  }
  return { countries, groups: gs, bad };
}
function parseSet(v: string, groups: Group[], allWords: string[]) {
  const s = v.trim();
  if (!s || allWords.includes(s.toLowerCase())) return { mode: allWords[0] === 'any' ? 'any' : 'all', countries: [], groups: [], bad: [] as string[] };
  if (s.toLowerCase() === 'same') return { mode: 'same', countries: [], groups: [], bad: [] as string[] };
  const m = /^all except\s+(.*)$/i.exec(s);
  return { mode: m ? 'allExcept' : 'list', ...parseList(m ? m[1] : s, groups) };
}

export async function exportCatalogue(): Promise<Buffer> {
  const [groups, lib, dests, products, rules, sups] = await Promise.all([listGroups(), listLibrary(), listDests(), listProducts(), listRules(), supplierList()]);
  const supName = new Map(sups.map((x) => [x.id, x.name]));
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Travel ERP';
  const sheet = (name: string, cols: [string, number][]) => {
    const ws = wb.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 1 }] });
    ws.columns = cols.map(([header, width]) => ({ header, width }));
    ws.getRow(1).font = { bold: true };
    return ws;
  };
  const destCode = new Map(dests.map((x) => [x.id, x.country]));
  const libName = new Map(lib.map((x) => [x.id, x.name]));
  sheet('Groups', [['Name', 24], ['Countries (codes)', 90]]).addRows(groups.map((g) => [g.name, g.countries.join(', ')]));
  sheet('Library', [['Name', 30], ['Kind', 16], ['Asked', 16], ['Fills from', 16], ['Help', 50], ['Formats', 14], ['Max MB', 8], ['Max files', 9], ['Options', 30]])
    .addRows(lib.map((r) => [r.name, label(REQ_KINDS, r.kind), r.scope === 'request' ? 'Per request' : 'Per traveller', r.profileField, r.help, r.formats.join(', '), r.maxMb, r.maxFiles, r.options.join('; ')]));
  sheet('Destinations', [['Country code', 12], ['Country', 24], ['Region', 14], ['Active', 8], ['No rule', 10], ['Notes', 60]])
    .addRows(dests.map((x) => [x.country, x.name, x.region, x.active ? 'yes' : 'no', x.noRule, x.notes]));
  sheet('Products', [['Destination', 11], ['Name', 34], ['Type', 16], ['Purposes', 24], ['Entries', 14], ['Validity days', 12], ['Stay days', 10], ['Processing min', 13],
    ['Processing max', 13], ['Express hours', 12], ['Express fee', 11], ['Price', 10], ['Child price', 10], ['Price for individuals', 12], ['Child price for individuals', 14], ['Cost', 10], ['Supplier', 22], ['How we apply', 20], ['Apply at name', 22], ['Apply at link', 34], ['Passport months', 13], ['Blank pages', 11],
    ['Appointment', 11], ['Min days before travel', 18], ['Active', 8], ['Requirements (* = required)', 70], ['Instructions', 60]])
    .addRows(products.map((p) => [destCode.get(p.destId) ?? '', p.name, label(VISA_TYPES, p.type), p.purposes.map((x) => label(PURPOSES, x)).join(', '), p.entries, p.validityDays, p.stayDays,
      p.procMin, p.procMax, p.expressOn ? p.expressHours : '', p.expressOn ? p.expressFee : '', p.price, p.childPrice ?? '', p.priceB2C ?? '', p.childPriceB2C ?? '', p.cost, supName.get(p.supplierId) ?? '', label(VIA_LIST, p.applyVia ?? 'auto'), p.applyName ?? '', p.applyUrl ?? '', p.passportMonths, p.blankPages,
      p.appointment ? 'yes' : 'no', p.minLeadDays, p.active ? 'yes' : 'no',
      p.reqs.map((r) => `${r.reqId ? libName.get(r.reqId) ?? '' : r.own?.name ?? ''}${r.required ? '*' : ''}`).filter((x) => x && x !== '*').join('; '), p.instructions]));
  const prodName = new Map(products.map((p) => [p.id, p.name]));
  sheet('Rules', [['Destination', 11], ['Passport', 40], ['Residence', 30], ['Condition', 22], ['Condition values', 24], ['Condition number', 10], ['Products (blank = all)', 40], ['Result', 14], ['Price override', 12], ['Note', 40]])
    .addRows(rules.map((r) => [destCode.get(r.destId) ?? '', setText(r.passport, groups, 'all'), setText(r.residence, groups, 'any'), r.cond.kind === 'none' ? '' : r.cond.kind,
      r.cond.values.map((v) => (v.startsWith('g:') ? groups.find((g) => g.id === v.slice(2))?.name ?? '' : v)).join(', '), r.cond.num || '',
      r.productIds.map((id) => prodName.get(id) ?? '').filter(Boolean).join('; '), label(RESULTS, r.result), r.over.price ?? '', r.note]));
  return Buffer.from(await wb.xlsx.writeBuffer());
}

const cellText = (v: unknown): string => {
  if (v == null) return '';
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === 'object') { const o = v as { text?: string; result?: unknown; richText?: { text: string }[] }; return String(o.text ?? o.result ?? o.richText?.map((x) => x.text).join('') ?? ''); }
  return String(v).trim();
};
function rowsOf(ws: Worksheet | undefined) {
  if (!ws) return [] as { n: number; get: (h: string) => string }[];
  const head = (ws.getRow(1).values as unknown[]).slice(1).map((h) => cellText(h).toLowerCase());
  const out: { n: number; get: (h: string) => string }[] = [];
  ws.eachRow({ includeEmpty: false }, (r, n) => {
    if (n === 1) return;
    const vals = (r.values as unknown[]).slice(1).map(cellText);
    if (!vals.some(Boolean)) return;
    out.push({ n, get: (h) => { const i = head.findIndex((x) => x.startsWith(h.toLowerCase())); return i < 0 ? '' : vals[i] ?? ''; } });
  });
  return out;
}

export type ImportSummary = { groups: number; library: number; destinations: number; products: number; rules: number; problems: string[] };
export async function importCatalogue(buf: Buffer, by: string): Promise<ImportSummary> {
  if (buf.length > 4 * 1024 * 1024) throw new HttpError(400, 'The file is over 4 MB.');
  await ensureVisaSeed();
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  try { await wb.xlsx.load(buf as unknown as ArrayBuffer); } catch { throw new HttpError(400, 'That Excel file can’t be read. Save it again as .xlsx and retry.'); }
  const d = await db();
  const now = new Date();
  const sum: ImportSummary = { groups: 0, library: 0, destinations: 0, products: 0, rules: 0, problems: [] };
  const bad = (sheet: string, n: number, m: string) => sum.problems.push(`${sheet}, row ${n}: ${m}`);
  const zmsg = (e: unknown) => (e as { issues?: { message: string }[] }).issues?.[0]?.message ?? (e as Error).message;

  // Groups
  for (const r of rowsOf(wb.getWorksheet('Groups'))) {
    try {
      const g = groupSchema.parse({ name: r.get('name'), countries: r.get('countries').split(/[,;]/).map((x) => x.trim()).filter(Boolean) });
      const ex = await d.collection(C.groups).findOne({ name: { $regex: `^${g.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, $options: 'i' } });
      if (ex) await d.collection(C.groups).updateOne({ _id: ex._id }, { $set: { countries: g.countries } });
      else await d.collection(C.groups).insertOne({ ...g, createdAt: now });
      sum.groups++;
    } catch (e) { bad('Groups', r.n, zmsg(e)); }
  }
  const groups = await listGroups();
  // Library
  for (const r of rowsOf(wb.getWorksheet('Library'))) {
    try {
      const kind = keyOf(REQ_KINDS, r.get('kind') || 'document');
      if (!kind) throw new Error(`Unknown kind “${r.get('kind')}”.`);
      const def = reqDefSchema.parse({
        ...EMPTY_REQ, name: r.get('name'), kind, scope: /request/i.test(r.get('asked')) ? 'request' : 'traveller', profileField: r.get('fills from'), help: r.get('help'),
        formats: kind === 'document' ? (r.get('formats') || 'pdf, jpg, png').split(/[,;]/).map((x) => x.trim().toLowerCase()).filter(Boolean) : [],
        maxMb: r.get('max mb') || 10, maxFiles: r.get('max files') || 1, options: r.get('options').split(';').map((x) => x.trim()).filter(Boolean),
      });
      const ex = await d.collection(C.reqs).findOne({ name: def.name });
      if (ex) await d.collection(C.reqs).updateOne({ _id: ex._id }, { $set: { ...def, sample: ex.sample ?? '', min: ex.min ?? '', max: ex.max ?? '', pattern: ex.pattern ?? '', patternHint: ex.patternHint ?? '' } });
      else await d.collection(C.reqs).insertOne({ ...def, createdAt: now });
      sum.library++;
    } catch (e) { bad('Library', r.n, zmsg(e)); }
  }
  // Destinations
  for (const r of rowsOf(wb.getWorksheet('Destinations'))) {
    try {
      const x = destSchema.parse({ country: r.get('country code'), region: r.get('region'), active: r.get('active') ? yes(r.get('active')) : true, noRule: r.get('no rule') === 'contact' ? 'contact' : 'hide', notes: r.get('notes') });
      await d.collection(C.dests).updateOne({ country: x.country }, { $set: { ...x, region: x.region || regionOf(x.country), name: countryName(x.country) }, $setOnInsert: { createdAt: now } }, { upsert: true });
      sum.destinations++;
    } catch (e) { bad('Destinations', r.n, zmsg(e)); }
  }
  const dests = await listDests();
  const destBy = (code: string) => dests.find((x) => x.country === code.trim().toUpperCase());
  const lib = await listLibrary();
  const sups = await supplierList();
  // Products
  for (const r of rowsOf(wb.getWorksheet('Products'))) {
    try {
      const dst = destBy(r.get('destination'));
      if (!dst) throw new Error(`Destination “${r.get('destination')}” isn’t on the Destinations sheet or in the system.`);
      const type = keyOf(VISA_TYPES, r.get('type') || 'evisa');
      if (!type) throw new Error(`Unknown visa type “${r.get('type')}”.`);
      const name = r.get('name');
      const ex = await d.collection(C.products).findOne({ destId: dst.id, name });
      const oldReqs = (ex?.reqs as ProductReq[]) ?? [];
      const reqText = r.get('requirements');
      let reqs = oldReqs;
      if (reqText) {
        reqs = [];
        for (const t of reqText.split(';').map((x) => x.trim()).filter(Boolean)) {
          const required = t.endsWith('*'), n = t.replace(/\*$/, '').trim();
          // The product's own requirement (not in the library) keeps its own settings.
          const own = oldReqs.find((x) => !x.reqId && x.own?.name.toLowerCase() === n.toLowerCase());
          if (own) { reqs.push({ ...own, required }); continue; }
          let li = lib.find((x) => x.name.toLowerCase() === n.toLowerCase());
          if (!li) {
            const ins = await d.collection(C.reqs).insertOne({ ...EMPTY_REQ, name: n, createdAt: now });
            li = { ...EMPTY_REQ, name: n, id: String(ins.insertedId) }; lib.push(li); sum.library++;
          }
          const prev = oldReqs.find((x) => x.reqId === li!.id);
          reqs.push(prev ? { ...prev, required } : { key: uid(), reqId: li.id, own: null, required, hidden: false, section: '', label: '', help: '', min: '', max: '', pattern: '' });
        }
      }
      const num = (h: string, dflt = 0) => (r.get(h) === '' ? dflt : Number(r.get(h)));
      // How we apply and the supplier: a blank cell keeps what the product has (older workbooks have no such columns).
      let supplierId = String(ex?.supplierId ?? '');
      if (r.get('supplier')) {
        const s = sups.find((x) => x.name.toLowerCase() === r.get('supplier').toLowerCase());
        if (!s) throw new Error(`Supplier “${r.get('supplier')}” not found: add it under Contacts first.`);
        supplierId = s.id;
      }
      const applyVia = r.get('how we apply') ? keyOf(VIA_LIST, r.get('how we apply')) : String(ex?.applyVia ?? 'auto');
      if (!applyVia) throw new Error(`How we apply: use ${VIA_LIST.map(([, l]) => `“${l}”`).join(', ')}.`);
      const p = productSchema.parse({
        ...(ex ?? {}), destId: dst.id, name, type,
        purposes: r.get('purposes').split(/[,;]/).map((x) => keyOf(PURPOSES, x)).filter(Boolean),
        entries: (r.get('entries') || 'single').toLowerCase(), validityDays: num('validity'), stayDays: num('stay'), procMin: num('processing min'), procMax: num('processing max'),
        expressOn: r.get('express hours') !== '', expressHours: num('express hours'), expressFee: num('express fee'), price: num('price'),
        childPrice: r.get('child price') === '' ? null : Number(r.get('child price')),
        supplierId, applyVia, applyName: r.get('apply at name') || String(ex?.applyName ?? ''), applyUrl: r.get('apply at link') || String(ex?.applyUrl ?? ''),
        priceB2C: r.get('price for individuals') === '' ? null : Number(r.get('price for individuals')), childPriceB2C: r.get('child price for individuals') === '' ? null : Number(r.get('child price for individuals')), cost: num('cost', Number(ex?.cost ?? 0)),
        passportMonths: num('passport months', 6), blankPages: num('blank pages', 2), appointment: yes(r.get('appointment')), minLeadDays: num('min days'),
        active: r.get('active') ? yes(r.get('active')) : true, instructions: r.get('instructions') || (ex?.instructions ?? ''), reqs,
      });
      if (ex) await d.collection(C.products).updateOne({ _id: ex._id }, { $set: { ...p, updatedAt: now, updatedBy: by } });
      else await d.collection(C.products).insertOne({ ...p, createdAt: now, createdBy: by });
      sum.products++;
    } catch (e) { bad('Products', r.n, zmsg(e)); }
  }
  // Rules: replace per destination named on the sheet
  const ruleRows = rowsOf(wb.getWorksheet('Rules'));
  const parsed: Record<string, unknown>[] = [];
  const products = await listProducts();
  const failed = new Set<string>();
  for (const r of ruleRows) {
    const dst = destBy(r.get('destination'));
    try {
      if (!dst) throw new Error(`Destination “${r.get('destination')}” not found.`);
      const pp = parseSet(r.get('passport'), groups, ['all']), rs = parseSet(r.get('residence'), groups, ['any']);
      if (pp.bad.length || rs.bad.length) throw new Error(`Unknown country or group: ${[...pp.bad, ...rs.bad].join(', ')}.`);
      const kind = r.get('condition') ? keyOf(RULE_CONDS, r.get('condition')) : 'none';
      if (!kind) throw new Error(`Unknown condition “${r.get('condition')}”.`);
      const values = r.get('condition values').split(/[,;]/).map((x) => x.trim()).filter(Boolean).map((v) => {
        const g = groups.find((x) => x.name.toLowerCase() === v.toLowerCase());
        return g ? `g:${g.id}` : kind === 'purpose' ? keyOf(PURPOSES, v) ?? v : v.toUpperCase();
      });
      const names = r.get('products').split(';').map((x) => x.trim()).filter(Boolean);
      const productIds = names.map((n) => products.find((p) => p.destId === dst.id && p.name.toLowerCase() === n.toLowerCase())?.id ?? `?${n}`);
      const missing = productIds.filter((x) => x.startsWith('?'));
      if (missing.length) throw new Error(`Product not found for ${dst.name}: ${missing.map((x) => x.slice(1)).join(', ')}.`);
      const result = keyOf(RESULTS, r.get('result') || 'offered');
      if (!result) throw new Error(`Unknown result “${r.get('result')}”.`);
      parsed.push({ ...ruleSchema.parse({
        destId: dst.id, passport: { mode: pp.mode, countries: pp.countries, groups: pp.groups }, residence: { mode: rs.mode, countries: rs.countries, groups: rs.groups },
        cond: { kind, values, num: Number(r.get('condition number')) || 0 }, productIds, result,
        over: { price: r.get('price override') === '' ? null : Number(r.get('price override')) }, note: r.get('note'),
      }), createdAt: now, createdBy: by });
    } catch (e) { bad('Rules', r.n, zmsg(e)); if (dst) failed.add(dst.id); }
  }
  // A destination with any rule row in error keeps its current rules untouched.
  for (const id of failed) sum.problems.push(`Rules for ${dests.find((x) => x.id === id)?.name}: not changed, fix the rows above and import again.`);
  const keep = parsed.filter((x) => !failed.has(String(x.destId)));
  const destIds = [...new Set(keep.map((x) => String(x.destId)))];
  if (destIds.length) {
    await d.collection(C.rules).deleteMany({ destId: { $in: destIds } });
    await d.collection(C.rules).insertMany(keep.map((x) => ({ _id: new ObjectId(), ...x })));
    sum.rules = keep.length;
  }
  return sum;
}
