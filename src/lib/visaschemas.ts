import { z } from 'zod';
import { isCountry } from './countries';
import { COND_ACTIONS, COND_OPS, DUE_KINDS, FORMATS, PURPOSES, REQ_KINDS, RESULTS, RULE_CONDS, VISA_TYPES } from './visa';

const keys = <T extends readonly (readonly [string, string])[]>(l: T) => l.map(([k]) => k) as [T[number][0], ...T[number][0][]];
const txt = (max = 2000) => z.string().trim().max(max).default('');
const country = z.string().trim().toUpperCase().refine(isCountry, 'Unknown country.');
const countries = z.array(country).max(300).default([]);
const ids = z.array(z.string().max(40)).max(300).default([]);
const nn = z.preprocess((v) => (v === '' || v === undefined ? null : v), z.coerce.number().min(0).nullable()).default(null);

export const reqDefSchema = z.object({
  name: z.string().trim().min(2, 'Name the requirement.').max(120),
  kind: z.enum(keys(REQ_KINDS)),
  scope: z.enum(['traveller', 'request']).default('traveller'),
  profileField: txt(40),
  help: txt(1000),
  formats: z.array(z.enum(FORMATS as [string, ...string[]])).default(['pdf', 'jpg', 'png']),
  maxMb: z.coerce.number().min(1).max(50).default(10),
  maxFiles: z.coerce.number().int().min(1).max(20).default(1),
  options: z.array(z.string().trim().min(1).max(100)).max(50).default([]),
  sample: txt(500),
  min: txt(40), max: txt(40), pattern: txt(200), patternHint: txt(200),
}).superRefine((r, ctx) => {
  if (r.kind === 'choice' && r.options.length < 2) ctx.addIssue({ code: 'custom', message: `${r.name}: a choice list needs at least two options.`, path: ['options'] });
  if (r.kind === 'document' && !r.formats.length) ctx.addIssue({ code: 'custom', message: `${r.name}: pick at least one accepted file format.`, path: ['formats'] });
  if (r.pattern) { try { new RegExp(r.pattern); } catch { ctx.addIssue({ code: 'custom', message: `${r.name}: the format pattern isn’t valid.`, path: ['pattern'] }); } }
});

export const destSchema = z.object({
  country, region: txt(40), active: z.boolean().default(true), notes: txt(4000), noRule: z.enum(['hide', 'contact']).default('hide'),
});

const productReq = z.object({
  key: z.string().min(1).max(40), reqId: z.string().max(40).default(''), own: reqDefSchema.nullable().default(null),
  required: z.boolean().default(true), hidden: z.boolean().default(false), section: txt(60), label: txt(120), help: txt(1000),
  min: txt(40), max: txt(40), pattern: txt(200),
}).refine((r) => !!r.reqId || !!r.own, 'Each requirement must come from the library or be defined here.');
const condition = z.object({
  id: z.string().min(1).max(40), join: z.enum(['and', 'or']).default('and'), note: txt(300),
  when: z.array(z.object({ field: z.string().min(1).max(60), op: z.enum(keys(COND_OPS)), value: txt(500) })).min(1, 'Each condition needs at least one “if” line.').max(20),
  then: z.array(z.object({ action: z.enum(keys(COND_ACTIONS)), target: txt(60), value: txt(500) })).min(1, 'Each condition needs at least one “then” line.').max(20),
});
const step = z.object({
  id: z.string().min(1).max(40), title: z.string().trim().min(2, 'Name each checklist step.').max(200), due: z.enum(keys(DUE_KINDS)).default('none'),
  days: z.coerce.number().int().min(0).max(365).default(0), who: z.enum(['assigned', 'user', 'role']).default('assigned'), whoId: txt(40), followUp: z.boolean().default(true),
});
export const productSchema = z.object({
  destId: z.string().min(1).max(40),
  name: z.string().trim().min(2, 'Name the visa product.').max(150),
  type: z.enum(keys(VISA_TYPES)),
  purposes: z.array(z.enum(keys(PURPOSES))).default([]),
  entries: z.enum(['single', 'double', 'multiple']).default('single'),
  validityDays: z.coerce.number().int().min(0).max(3650).default(0),
  stayDays: z.coerce.number().int().min(0).max(3650).default(0),
  procMin: z.coerce.number().int().min(0).max(365).default(0),
  procMax: z.coerce.number().int().min(0).max(365).default(0),
  expressOn: z.boolean().default(false), expressHours: z.coerce.number().int().min(0).max(720).default(0), expressFee: z.coerce.number().min(0).default(0),
  price: z.coerce.number().min(0).default(0), childPrice: nn, priceB2C: nn, childPriceB2C: nn,
  applyVia: z.enum(['auto', 'online', 'embassy', 'provider']).default('auto'), applyName: txt(200), applyUrl: z.union([z.literal(''), z.string().trim().url('The application link must start with https://').max(500)]).default(''), childAge: z.coerce.number().int().min(0).max(25).default(12),
  cost: z.coerce.number().min(0).default(0), supplierId: txt(40),
  passportMonths: z.coerce.number().int().min(0).max(24).default(6), blankPages: z.coerce.number().int().min(0).max(10).default(2),
  appointment: z.boolean().default(false), appointmentPlace: txt(300),
  minLeadDays: z.coerce.number().int().min(0).max(365).default(0),
  closures: z.array(z.object({ from: z.string().max(10), to: z.string().max(10), note: txt(200) })).max(50).default([]),
  agencies: z.object({ mode: z.enum(['all', 'selected']).default('all'), ids }).default({ mode: 'all', ids: [] }),
  instructions: txt(8000), active: z.boolean().default(true),
  reqs: z.array(productReq).max(100).default([]),
  conditions: z.array(condition).max(100).default([]),
  checklist: z.array(step).max(100).default([]),
}).superRefine((p, ctx) => {
  if (p.procMax && p.procMin > p.procMax) ctx.addIssue({ code: 'custom', message: 'Processing time: the shortest is longer than the longest.', path: ['procMax'] });
  for (const c of p.closures) if (!c.from || !c.to || c.from > c.to) ctx.addIssue({ code: 'custom', message: 'Each closed period needs a start and an end, in that order.', path: ['closures'] });
  if (p.applyVia === 'provider' && !p.supplierId) ctx.addIssue({ code: 'custom', message: 'Applying through a provider: choose the provider (Supplier, under Processing and price).', path: ['supplierId'] });
  if (p.agencies.mode === 'selected' && !p.agencies.ids.length) ctx.addIssue({ code: 'custom', message: 'Pick at least one agency, or offer it to all agencies.', path: ['agencies'] });
  const keySet = new Set(p.reqs.map((r) => r.key));
  if (keySet.size !== p.reqs.length) ctx.addIssue({ code: 'custom', message: 'The same requirement is listed twice.', path: ['reqs'] });
  p.conditions.forEach((c, i) => {
    for (const w of c.when) if (w.field.startsWith('req:') && !keySet.has(w.field.slice(4))) ctx.addIssue({ code: 'custom', message: `Condition ${i + 1} looks at a requirement that is no longer on this product.`, path: ['conditions'] });
    for (const t of c.then) {
      if (['require', 'optional', 'hide', 'show'].includes(t.action) && !keySet.has(t.target)) ctx.addIssue({ code: 'custom', message: `Condition ${i + 1}: choose which requirement it changes.`, path: ['conditions'] });
      if (t.action === 'surcharge' && !(Number(t.value) > 0)) ctx.addIssue({ code: 'custom', message: `Condition ${i + 1}: enter the surcharge amount.`, path: ['conditions'] });
      if ((t.action === 'warn' || t.action === 'block') && !t.value) ctx.addIssue({ code: 'custom', message: `Condition ${i + 1}: write the message the agency will see.`, path: ['conditions'] });
    }
  });
  p.checklist.forEach((s) => { if ((s.who === 'user' || s.who === 'role') && !s.whoId) ctx.addIssue({ code: 'custom', message: `Checklist “${s.title}”: choose the person or role.`, path: ['checklist'] }); });
});

const set = z.object({ mode: z.enum(['all', 'list', 'allExcept']), countries, groups: ids });
const rset = z.object({ mode: z.enum(['any', 'same', 'list', 'allExcept']), countries, groups: ids });
export const ruleSchema = z.object({
  destId: z.string().min(1).max(40),
  passport: set, residence: rset,
  cond: z.object({ kind: z.enum(keys(RULE_CONDS)).default('none'), values: z.array(z.string().max(40)).max(300).default([]), num: z.coerce.number().min(0).max(120).default(0) }).default({ kind: 'none', values: [], num: 0 }),
  productIds: ids, result: z.enum(keys(RESULTS)),
  over: z.object({ price: nn, childPrice: nn, procMin: nn, procMax: nn, addReqs: ids, removeReqs: ids }).default({ price: null, childPrice: null, procMin: null, procMax: null, addReqs: [], removeReqs: [] }),
  note: txt(500),
}).superRefine((r, ctx) => {
  if (r.passport.mode !== 'all' && !r.passport.countries.length && !r.passport.groups.length) ctx.addIssue({ code: 'custom', message: 'Choose the passports this rule is for.', path: ['passport'] });
  if ((r.residence.mode === 'list' || r.residence.mode === 'allExcept') && !r.residence.countries.length && !r.residence.groups.length) ctx.addIssue({ code: 'custom', message: 'Choose the countries of residence.', path: ['residence'] });
  if ((r.cond.kind === 'holdsVisa' || r.cond.kind === 'purpose') && !r.cond.values.length) ctx.addIssue({ code: 'custom', message: 'Choose what the extra condition checks.', path: ['cond'] });
  if (['ageUnder', 'ageFrom', 'permitMonths'].includes(r.cond.kind) && !(r.cond.num > 0)) ctx.addIssue({ code: 'custom', message: 'Enter the number for the extra condition.', path: ['cond'] });
});
export const groupSchema = z.object({ name: z.string().trim().min(2, 'Name the group.').max(60), countries: z.array(country).min(1, 'Add at least one country.').max(300) });
