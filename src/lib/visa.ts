/**
 * Global Visa: the catalogue's shapes and the two engines that read it. Safe to use in the browser, so the
 * setup page's Preview and Rule tester run exactly the code the portal will run.
 *
 * - Eligibility: which destinations and products a traveller's passport + residence can request (rules matrix).
 * - Form: which requirements a traveller sees, required or not, after the product's if → then conditions.
 */
import { countryName, REGION_NAMES } from './countries';

export const VISA_TYPES = [
  ['sticker', 'Sticker visa'], ['evisa', 'eVisa'], ['evoa', 'eVOA'], ['voa', 'Visa on arrival'], ['security', 'Security approval'],
  ['transit', 'Transit'], ['eta', 'ETA'], ['other', 'Other'],
] as const;
export type VisaType = (typeof VISA_TYPES)[number][0];
export const VISA_BADGE: Record<string, string> = { sticker: 'Sticker', evisa: 'eVisa', evoa: 'eVOA', voa: 'VOA', security: 'Security', transit: 'Transit', eta: 'ETA', other: 'Other' };
export const PURPOSES = [
  ['tourism', 'Tourism'], ['business', 'Business'], ['family', 'Family visit'], ['transit', 'Transit'], ['work', 'Work'], ['study', 'Study'],
  ['medical', 'Medical'], ['religious', 'Religious (Hajj, Umrah)'],
] as const;
export const ENTRIES = [['single', 'Single entry'], ['double', 'Double entry'], ['multiple', 'Multiple entry']] as const;
export const REQ_KINDS = [['document', 'Document upload'], ['text', 'Text'], ['date', 'Date'], ['number', 'Number'], ['choice', 'Choice list'], ['yesno', 'Yes / No']] as const;
export type ReqKind = (typeof REQ_KINDS)[number][0];
export const REQ_SCOPES = [['traveller', 'Per traveller'], ['request', 'Once per request']] as const;
/** Traveller details the portal already keeps: a requirement linked to one fills itself from the saved traveller. */
export const PROFILE_FIELDS = [
  ['', 'Not linked'], ['givenName', 'Given name'], ['familyName', 'Family name'], ['bornOn', 'Date of birth'], ['gender', 'Gender'],
  ['nationality', 'Nationality'], ['passportNumber', 'Passport number'], ['passportExpiry', 'Passport expiry'], ['email', 'Email'], ['phone', 'Phone'],
] as const;
export const SECTIONS = ['Personal details', 'Passport', 'Travel', 'Financial', 'Employment', 'Documents', 'Other'];
export const REGIONS = REGION_NAMES;
export const FORMATS = ['pdf', 'jpg', 'png'];
export const RESULTS = [['offered', 'Offered'], ['notNeeded', 'Visa not needed'], ['contact', 'Contact us'], ['notOffered', 'Not offered']] as const;
export type RuleResult = (typeof RESULTS)[number][0];

export type ReqDef = {
  name: string; kind: ReqKind; scope: 'traveller' | 'request'; profileField: string; help: string;
  formats: string[]; maxMb: number; maxFiles: number; options: string[]; sample: string;
  min: string; max: string; pattern: string; patternHint: string;
};
export type LibraryReq = ReqDef & { id: string; used?: number };
export const EMPTY_REQ: ReqDef = { name: '', kind: 'document', scope: 'traveller', profileField: '', help: '', formats: ['pdf', 'jpg', 'png'], maxMb: 10, maxFiles: 1, options: [], sample: '', min: '', max: '', pattern: '', patternHint: '' };

/** A requirement on a product: from the library (reqId) or the product's own (own). */
export type ProductReq = {
  key: string; reqId: string; own: ReqDef | null; required: boolean; hidden: boolean; section: string;
  label: string; help: string; min: string; max: string; pattern: string;
};
export type CondWhen = { field: string; op: 'is' | 'isNot' | 'lt' | 'gt' | 'in' | 'notIn' | 'empty' | 'notEmpty'; value: string };
export type CondThen = { action: 'require' | 'optional' | 'hide' | 'show' | 'surcharge' | 'warn' | 'block'; target: string; value: string };
export type Condition = { id: string; join: 'and' | 'or'; when: CondWhen[]; then: CondThen[]; note: string };
export type CheckStep = {
  id: string; title: string; due: 'none' | 'afterSubmitted' | 'afterAccepted' | 'beforeTravel' | 'onAppointment' | 'onDecision' | 'afterPrevious';
  days: number; who: 'assigned' | 'user' | 'role'; whoId: string; followUp: boolean;
};
export const DUE_KINDS = [
  ['none', 'No due date'], ['afterSubmitted', 'days after submitted'], ['afterAccepted', 'days after accepted'], ['beforeTravel', 'days before travel'],
  ['onAppointment', 'days after the appointment date'], ['onDecision', 'days after the expected decision date'], ['afterPrevious', 'days after the previous step is done'],
] as const;
export const COND_OPS = [['is', 'is'], ['isNot', 'is not'], ['lt', 'is under'], ['gt', 'is over'], ['in', 'is one of'], ['notIn', 'is none of'], ['empty', 'is empty'], ['notEmpty', 'is filled']] as const;
export const COND_ACTIONS = [
  ['require', 'Make required'], ['optional', 'Make optional'], ['hide', 'Hide'], ['show', 'Show'], ['surcharge', 'Add surcharge (USD)'],
  ['warn', 'Show a warning'], ['block', 'Block the request'],
] as const;
/** What a condition can look at, besides the answer to any requirement of the product. */
export const COND_FIELDS = [
  ['age', 'Age'], ['gender', 'Gender (m / f)'], ['nationality', 'Nationality (country code)'], ['residence', 'Residence (country code)'],
  ['purpose', 'Purpose of travel'], ['stayDays', 'Length of stay (days)'], ['travellers', 'Travellers on the request'], ['daysToTravel', 'Days until travel'],
] as const;

export type Closure = { from: string; to: string; note: string };
export type VisaProduct = {
  id: string; destId: string; name: string; type: VisaType; purposes: string[]; entries: string; validityDays: number; stayDays: number;
  procMin: number; procMax: number; expressOn: boolean; expressHours: number; expressFee: number;
  price: number; childPrice: number | null; childAge: number; cost: number; supplierId: string;
  /** Individual customers (B2C); blank = the agency price. */
  priceB2C: number | null; childPriceB2C: number | null;
  /** Where we apply: the government portal (online visas) or the embassy / VFS centre, and its link. */
  applyName: string; applyUrl: string;
  /** How we apply: by visa type (auto), online, at the embassy / VFS, or through a provider (the product's supplier). */
  applyVia: 'auto' | ApplyVia;
  passportMonths: number; blankPages: number; appointment: boolean; appointmentPlace: string;
  minLeadDays: number; closures: Closure[]; agencies: { mode: 'all' | 'selected'; ids: string[] };
  instructions: string; active: boolean; reqs: ProductReq[]; conditions: Condition[]; checklist: CheckStep[];
};
export type Destination = { id: string; country: string; name: string; region: string; active: boolean; notes: string; noRule: 'hide' | 'contact' };
export type Group = { id: string; name: string; countries: string[] };

export type CountrySet = { mode: 'all' | 'list' | 'allExcept'; countries: string[]; groups: string[] };
export type ResidenceSet = { mode: 'any' | 'same' | 'list' | 'allExcept'; countries: string[]; groups: string[] };
export type RuleCond = { kind: 'none' | 'holdsVisa' | 'ageUnder' | 'ageFrom' | 'purpose' | 'permitMonths'; values: string[]; num: number };
export const RULE_CONDS = [
  ['none', 'No extra condition'], ['holdsVisa', 'Holds a valid visa or residence of'], ['ageUnder', 'Traveller is under (age)'], ['ageFrom', 'Traveller is at least (age)'],
  ['purpose', 'Purpose of travel is'], ['permitMonths', 'Residence permit valid at least (months)'],
] as const;
export type Rule = {
  id: string; destId: string; passport: CountrySet; residence: ResidenceSet; cond: RuleCond; productIds: string[]; result: RuleResult;
  over: { price: number | null; childPrice: number | null; procMin: number | null; procMax: number | null; addReqs: string[]; removeReqs: string[] };
  note: string;
  /** Set when equally specific rules are combined: each product's own changes. */
  overFor?: Record<string, Rule['over']>;
};
export const EMPTY_RULE_OVER: Rule['over'] = { price: null, childPrice: null, procMin: null, procMax: null, addReqs: [], removeReqs: [] };

/* ------------------------------------------------------------------ eligibility ------------------------------------------------------------------ */
export type Ctx = { passport: string; residence: string; holds?: string[] | null; age?: number | null; purpose?: string | null; permitMonths?: number | null };
type GroupMap = Map<string, string[]>;
export const groupMap = (groups: Group[]): GroupMap => new Map(groups.map((g) => [g.id, g.countries]));
const inGroups = (c: string, ids: string[], gm: GroupMap) => ids.some((g) => gm.get(g)?.includes(c));

/** How closely a set names a country: 4 by name, 3 through a group, 2 as "all except", 1 for everyone; 0 = no match. */
export function passportScore(s: CountrySet, c: string, gm: GroupMap): number {
  const named = s.countries.includes(c), grouped = inGroups(c, s.groups, gm);
  if (s.mode === 'all') return 1;
  if (s.mode === 'allExcept') return named || grouped ? 0 : 2;
  return named ? 4 : grouped ? 3 : 0;
}
export function residenceScore(s: ResidenceSet, res: string, passport: string, gm: GroupMap): number {
  if (s.mode === 'any') return 1;
  if (s.mode === 'same') return res === passport ? 4 : 0;
  const named = s.countries.includes(res), grouped = inGroups(res, s.groups, gm);
  if (s.mode === 'allExcept') return named || grouped ? 0 : 2;
  return named ? 4 : grouped ? 3 : 0;
}
/** met / unmet, or unknown when the answer it needs hasn't been given (the portal then asks the question). */
export function condState(c: RuleCond, ctx: Ctx, gm: GroupMap): 'met' | 'unmet' | 'unknown' {
  switch (c.kind) {
    case 'none': return 'met';
    case 'holdsVisa': {
      if (ctx.holds == null) return 'unknown';
      const want = c.values.flatMap((v) => (v.startsWith('g:') ? gm.get(v.slice(2)) ?? [] : [v]));
      return ctx.holds.some((h) => want.includes(h)) ? 'met' : 'unmet';
    }
    case 'ageUnder': return ctx.age == null ? 'unknown' : ctx.age < c.num ? 'met' : 'unmet';
    case 'ageFrom': return ctx.age == null ? 'unknown' : ctx.age >= c.num ? 'met' : 'unmet';
    case 'purpose': return !ctx.purpose ? 'unknown' : c.values.includes(ctx.purpose) ? 'met' : 'unmet';
    case 'permitMonths': return ctx.permitMonths == null ? 'unknown' : ctx.permitMonths >= c.num ? 'met' : 'unmet';
  }
}
export const QUESTION: Record<RuleCond['kind'], string> = {
  none: '', holdsVisa: 'Does the traveller hold a valid visa or residence of another country?', ageUnder: 'Traveller’s age', ageFrom: 'Traveller’s age',
  purpose: 'Purpose of travel', permitMonths: 'Months left on the residence permit',
};
const ORDER: Record<RuleResult, number> = { notOffered: 0, contact: 1, notNeeded: 2, offered: 3 };
export const ruleScore = (r: Rule, ctx: Ctx, gm: GroupMap) => {
  const p = passportScore(r.passport, ctx.passport, gm), s = residenceScore(r.residence, ctx.residence, ctx.passport, gm);
  return p && s ? p * 100 + s * 10 + (r.cond.kind === 'none' ? 0 : 5) : 0;
};

export type DestOutcome = {
  result: RuleResult | 'none'; rule: Rule | null; score: number; questions: RuleCond['kind'][];
  /** A more specific rule might apply once its question is answered. */
  depends: boolean;
};
/** The rule that decides one destination for this traveller: the most specific matching one (ties: the most cautious). */
export function decideDestination(rules: Rule[], ctx: Ctx, gm: GroupMap): DestOutcome {
  const cands = rules.map((r) => ({ r, score: ruleScore(r, ctx, gm) })).filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || ORDER[a.r.result] - ORDER[b.r.result]);
  const questions = new Set<RuleCond['kind']>();
  for (const { r, score } of cands) {
    const st = condState(r.cond, ctx, gm);
    if (st === 'unknown') { questions.add(r.cond.kind); continue; }
    if (st === 'met') {
      // Equally specific “Offered” rules add up: each can offer its own products to the same travellers.
      let rule = r;
      if (r.result === 'offered') {
        const same = cands.filter((c) => c.r !== r && c.score === score && c.r.result === 'offered' && condState(c.r.cond, ctx, gm) === 'met');
        if (same.length) {
          const all = [r, ...same.map((c) => c.r)];
          // Each product keeps the price and requirement changes of the rule that offers it.
          const overFor: Record<string, Rule['over']> = {};
          for (const x of [...all].reverse()) for (const pid of x.productIds) overFor[pid] = x.over;
          rule = { ...r, productIds: all.some((x) => !x.productIds.length) ? [] : [...new Set(all.flatMap((x) => x.productIds))], overFor };
        }
      }
      return { result: r.result, rule, score, questions: [...questions], depends: questions.size > 0 };
    }
  }
  return { result: 'none', rule: null, score: 0, questions: [...questions], depends: questions.size > 0 };
}

/** The changes (price, requirements…) that apply to one product under a rule. */
export const overOf = (r: Rule, productId: string): Rule['over'] => r.overFor?.[productId] ?? r.over;
export type ProductOffer = { product: VisaProduct; price: number; childPrice: number | null; procMin: number; procMax: number; unavailable: string };
/** Why a product can't be requested (agency, lead time, closures, purpose), or '' when it can. */
export function productBlock(p: VisaProduct, o: { agencyId?: string; travelDate?: string; today?: string; purpose?: string | null }): string {
  if (p.agencies.mode === 'selected' && o.agencyId && !p.agencies.ids.includes(o.agencyId)) return 'Not offered to this agency';
  if (o.purpose && p.purposes.length && !p.purposes.includes(o.purpose)) return 'Not for this purpose of travel';
  if (o.travelDate) {
    const today = o.today ?? new Date().toISOString().slice(0, 10);
    const days = Math.round((Date.parse(o.travelDate) - Date.parse(today)) / 864e5);
    if (p.minLeadDays && days < p.minLeadDays) return `Needs at least ${p.minLeadDays} days before travel`;
    const c = p.closures.find((x) => x.from && x.to && today >= x.from && today <= x.to);
    if (c) return `Closed until ${c.to}${c.note ? ` (${c.note})` : ''}`;
  }
  return '';
}
export function offersFor(o: DestOutcome, products: VisaProduct[], opt: Parameters<typeof productBlock>[1] = {}): ProductOffer[] {
  if (o.result !== 'offered' || !o.rule) return [];
  const r = o.rule;
  return products.filter((p) => p.active && (!r.productIds.length || r.productIds.includes(p.id))).map((p) => {
    const ov = overOf(r, p.id);
    return { product: p, price: ov.price ?? p.price, childPrice: ov.childPrice ?? p.childPrice, procMin: ov.procMin ?? p.procMin, procMax: ov.procMax ?? p.procMax, unavailable: productBlock(p, opt) };
  });
}

/* ------------------------------------------------------------------ the form ------------------------------------------------------------------ */
export type FormCtx = { age?: number | null; gender?: string; nationality?: string; residence?: string; purpose?: string; stayDays?: number | null; travellers?: number | null; daysToTravel?: number | null };
export type FormItem = { key: string; def: ReqDef; required: boolean; visible: boolean; section: string; label: string; help: string; /** Position in the product's list, 1… */ n: number };
export type FormResult = { items: FormItem[]; surcharge: number; warnings: string[]; blocks: string[] };

/** The requirement as the agency sees it on this product: library definition, then the product's own wording and checks. */
export function resolveReq(r: ProductReq, lib: Map<string, LibraryReq>): ReqDef | null {
  const base = r.reqId ? lib.get(r.reqId) ?? null : r.own;
  if (!base) return null;
  return { ...base, min: r.min || base.min, max: r.max || base.max, pattern: r.pattern || base.pattern };
}
const num = (v: unknown) => (v === '' || v == null || Number.isNaN(Number(v)) ? null : Number(v));
function test(w: CondWhen, ctx: FormCtx, answers: Record<string, string>): boolean {
  const raw = w.field.startsWith('req:') ? answers[w.field.slice(4)] ?? '' : String((ctx as Record<string, unknown>)[w.field] ?? '');
  const a = raw.trim().toLowerCase(), list = w.value.split(',').map((x) => x.trim().toLowerCase()).filter(Boolean), v = w.value.trim().toLowerCase();
  switch (w.op) {
    case 'is': return a === v;
    case 'isNot': return a !== v;
    case 'lt': return num(a) != null && num(v) != null && num(a)! < num(v)!;
    case 'gt': return num(a) != null && num(v) != null && num(a)! > num(v)!;
    case 'in': return list.includes(a);
    case 'notIn': return !!a && !list.includes(a);
    case 'empty': return !a;
    case 'notEmpty': return !!a;
  }
}
export function conditionMet(c: Condition, ctx: FormCtx, answers: Record<string, string>) {
  if (!c.when.length) return false;
  return c.join === 'or' ? c.when.some((w) => test(w, ctx, answers)) : c.when.every((w) => test(w, ctx, answers));
}
export function evaluateForm(reqs: ProductReq[], conditions: Condition[], lib: Map<string, LibraryReq>, ctx: FormCtx, answers: Record<string, string> = {}): FormResult {
  const items: FormItem[] = reqs.flatMap((r, i) => {
    const def = resolveReq(r, lib);
    return def ? [{ key: r.key, def, required: r.required, visible: !r.hidden, section: r.section || 'Other', label: r.label || def.name, help: r.help || def.help, n: i + 1 }] : [];
  });
  const by = new Map(items.map((i) => [i.key, i]));
  const out: FormResult = { items, surcharge: 0, warnings: [], blocks: [] };
  // A field hidden by default and brought in by a condition sits right after the field that condition checks.
  const hiddenByDefault = new Set(reqs.filter((r) => r.hidden).map((r) => r.key));
  const anchor = new Map<string, string>();
  for (const c of conditions) {
    if (!conditionMet(c, ctx, answers)) continue;
    const from = c.when.find((w) => w.field.startsWith('req:'))?.field.slice(4);
    for (const t of c.then) {
      const it = by.get(t.target);
      if (it && from && from !== t.target && by.has(from) && hiddenByDefault.has(t.target) && (t.action === 'show' || t.action === 'require') && !anchor.has(t.target)) anchor.set(t.target, from);
      if (t.action === 'require' && it) { it.required = true; it.visible = true; }
      else if (t.action === 'optional' && it) it.required = false;
      else if (t.action === 'hide' && it) it.visible = false;
      else if (t.action === 'show' && it) it.visible = true;
      else if (t.action === 'surcharge') out.surcharge += Number(t.value) || 0;
      else if (t.action === 'warn' && t.value) out.warnings.push(t.value);
      else if (t.action === 'block') out.blocks.push(t.value || 'This traveller can’t apply for this visa.');
    }
  }
  if (anchor.size) {
    const kids = new Map<string, FormItem[]>();
    for (const i of items) { const a = anchor.get(i.key); if (a) kids.set(a, [...(kids.get(a) ?? []), i]); }
    const ordered: FormItem[] = [], seen = new Set<string>();
    const put = (i: FormItem, section: string | null) => {
      if (seen.has(i.key)) return;
      seen.add(i.key);
      ordered.push(section ? { ...i, section } : i);
      for (const k of kids.get(i.key) ?? []) put(k, section ?? i.section);
    };
    for (const i of items) if (!anchor.has(i.key)) put(i, null);
    for (const i of items) if (!seen.has(i.key)) put(i, null); // loops of conditions: keep the rest in list order
    out.items = ordered;
  }
  return out;
}
/** A field answer that breaks the requirement's checks, or ''. */
export function fieldError(d: ReqDef, v: string, required: boolean): string {
  if (!v.trim()) return required ? 'Required.' : '';
  if (d.kind === 'number') { const n = Number(v); if (Number.isNaN(n)) return 'Enter a number.'; if (d.min && n < Number(d.min)) return `At least ${d.min}.`; if (d.max && n > Number(d.max)) return `At most ${d.max}.`; }
  if (d.kind === 'date') { if (d.min && v < d.min) return `On or after ${d.min}.`; if (d.max && v > d.max) return `On or before ${d.max}.`; }
  if (d.kind === 'text') {
    if (d.min && v.length < Number(d.min)) return `At least ${d.min} characters.`;
    if (d.max && v.length > Number(d.max)) return `At most ${d.max} characters.`;
    if (d.pattern) { try { if (!new RegExp(`^(?:${d.pattern})$`).test(v)) return d.patternHint || 'Not in the expected format.'; } catch { /* a broken pattern is ignored */ } }
  }
  return '';
}
export const uid = () => Math.random().toString(36).slice(2, 10);

/* ------------------------------------------------------------------ wording ------------------------------------------------------------------ */
const names = (s: { countries: string[]; groups: string[] }, groups: Group[]) =>
  [...s.groups.map((g) => groups.find((x) => x.id === g)?.name ?? 'deleted group'), ...s.countries.map(countryName)].join(', ');
export function describePassport(s: CountrySet, groups: Group[]) {
  return s.mode === 'all' ? 'All passports' : s.mode === 'allExcept' ? `All passports except ${names(s, groups)}` : names(s, groups);
}
export function describeResidence(s: ResidenceSet, groups: Group[]) {
  return s.mode === 'any' ? 'Any residence' : s.mode === 'same' ? 'Living in their passport country' : s.mode === 'allExcept' ? `Living anywhere except ${names(s, groups)}` : `Living in ${names(s, groups)}`;
}
export function describeCond(c: RuleCond, groups: Group[]) {
  const v = c.values.map((x) => (x.startsWith('g:') ? groups.find((g) => g.id === x.slice(2))?.name ?? 'deleted group' : PURPOSES.find(([k]) => k === x)?.[1] ?? countryName(x))).join(', ');
  switch (c.kind) {
    case 'none': return '';
    case 'holdsVisa': return `holds a valid visa or residence of ${v}`;
    case 'ageUnder': return `under ${c.num}`;
    case 'ageFrom': return `aged ${c.num} or more`;
    case 'purpose': return `travelling for ${v}`;
    case 'permitMonths': return `residence permit valid ${c.num}+ months`;
  }
}

/* ------------------------------------------------------------------ requests (11.1) ------------------------------------------------------------------ */
export const VR_STATES = [
  ['draft', 'Draft'], ['approval', 'Waiting for agency approval'], ['submitted', 'Submitted'], ['review', 'Under review'], ['info', 'Information needed'],
  ['process', 'Applied, waiting for decision'], ['done', 'Completed'], ['cancelled', 'Cancelled'],
] as const;
export type VRStatus = (typeof VR_STATES)[number][0];
export const VR_BADGE: Record<string, string> = { draft: '', approval: 'b-amber', submitted: 'b-accent', review: 'b-accent', info: 'b-amber', process: 'b-accent', done: 'b-green', cancelled: 'b-red' };
/** Statuses in which the client can still change answers and files (a draft, or when we asked for information). */
export const EDITABLE: string[] = ['draft', 'info'];
export const VISA_FILE = '__visa';
/** Files sent with a message (not tied to a requirement). */
export const MSG_FILE = '__msg';
/** Our receipts and invoices for the application: staff only, kept after the documents are deleted. */
export const RECEIPT = '__receipt';
export const RECEIPT_KINDS = [['govfee', 'Government fee receipt'], ['provider', 'Provider invoice'], ['other', 'Other']] as const;
export type VOutcome = { result: 'approved' | 'refused'; visaNo: string; validFrom: string; validTo: string; reason: string; at: string; by: string };
export type VStep = { id: string; title: string; dueKind: string; days: number; due: string; userId: string; userName: string; roleId: string; followUp: boolean; done: boolean; doneAt: string; doneBy: string };
export type ApplyVia = 'online' | 'embassy' | 'provider';
export const APPLY_VIA: [ApplyVia, string][] = [['online', 'Online (government portal)'], ['embassy', 'At the embassy / VFS'], ['provider', 'Through a provider']];
export type VEmbassy = {
  appRef: string; appointmentDate: string; appointmentPlace: string; lodgedDate: string; expectedDate: string; where: string; paidDate: string; payRef: string;
  /** How this request is applied for; blank on older requests = by visa type. Provider: the supplier, their reference, fee per traveller and invoice. */
  via: ApplyVia | ''; providerId: string; providerName: string; providerFee: number | null; providerInvoice: string;
};
export const EMPTY_EMBASSY: VEmbassy = { appRef: '', appointmentDate: '', appointmentPlace: '', lodgedDate: '', expectedDate: '', where: '', paidDate: '', payRef: '', via: '', providerId: '', providerName: '', providerFee: null, providerInvoice: '' };
/** Visas applied for online, on a government portal, rather than at an embassy or VFS centre. */
export const ONLINE_TYPES = ['evisa', 'evoa', 'eta', 'security'];
export const isOnline = (type: string) => ONLINE_TYPES.includes(type);
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** 2027-01-23 → 23 Jan 2027 (the same on the server and in the browser). */
export const fmtD = (d: string) => (/^\d{4}-\d{2}-\d{2}/.test(d) ? `${Number(d.slice(8, 10))} ${MONTHS[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}` : d);
/** The status as people read it: “applied” says online or at the embassy, by visa type. */
export const viaOf = (r: { productType: string; embassy?: { via?: string } }): ApplyVia => (r.embassy?.via as ApplyVia) || (isOnline(r.productType) ? 'online' : 'embassy');
export const VIA_STATUS: Record<ApplyVia, string> = { online: 'Applied online, waiting for decision', embassy: 'Applied at the embassy, waiting for decision', provider: 'Sent to provider, waiting for decision' };
export const statusText = (r: { status: string; productType: string; embassy?: { via?: string } }) =>
  r.status === 'process' ? VIA_STATUS[viaOf(r)] : VR_STATES.find(([k]) => k === r.status)?.[1] ?? r.status;
export type VTraveller = { id: string; givenName: string; familyName: string; bornOn: string; gender: string; passportNumber: string; passportExpiry: string; answers: Record<string, string> };
export type VDoc = { id: string; reqKey: string; travellerId: string; name: string; size: number; type: string; at: string; by: string; fromPortal?: boolean; /** Receipts: the kind and amount. */ kind?: string; amount?: number | null };
export type VMessage = { at: string; by: string; side: 'customer' | 'staff' | 'system'; text: string; /** Who it was sent to and how, e.g. “the agency · email, WhatsApp”. */ to?: string; /** Files sent with it (ids of docs on the request). */ files?: { id: string; name: string }[] };
export type VPriceLine = { travellerId: string; name: string; base: number; child: boolean; surcharge: number; express: number; total: number };
export type VisaRequest = {
  id: string; ref: string; contactId: string; contactName: string; contactType: string; source: 'portal' | 'staff'; createdById: string; createdBy: string;
  /** The CRM opportunity it belongs to. */
  leadId: string; leadRef: string;
  passport: string; residence: string; holds: string[] | null; purpose: string; destId: string; destName: string; productId: string; productName: string; productType: string;
  express: boolean; travelDate: string; returnDate: string; travellers: VTraveller[]; answers: Record<string, string>; docs: VDoc[];
  status: VRStatus; approval: { by: string; at: string; skipped?: boolean; reason?: string } | null; rejected: { by: string; at: string; reason: string } | null;
  messages: VMessage[]; price: { lines: VPriceLine[]; total: number } | null; createdAt: string; submittedAt: string;
  /* The visa desk (11.2). Steps, internal notes, booking and invoice are never sent to the portal. */
  assignedId: string; assignedName: string; acceptedAt: string; review: Record<string, { state: 'ok' | 'fix'; note: string; /** The agency sent a new file for it from the messages. */ replaced?: boolean }>;
  embassy: VEmbassy; outcomes: Record<string, VOutcome>; steps: VStep[]; notes: VMessage[]; bookingId: string; bookingRef: string; invoiceId: string; /** Through a provider: the purchase order for their fees. */ purchaseId: string; purchaseRef: string; closedAt: string; purgedAt: string;
};
export const reviewKey = (travellerId: string, reqKey: string) => `${travellerId || 'request'}|${reqKey}`;
export const blankTraveller = (): VTraveller => ({ id: uid(), givenName: '', familyName: '', bornOn: '', gender: '', passportNumber: '', passportExpiry: '', answers: {} });
export const travellerName = (t: VTraveller) => `${t.givenName} ${t.familyName}`.trim() || 'New traveller';
/** Profile fields a requirement can fill from; nationality is the request's passport. */
export const PROFILE_KEYS = ['givenName', 'familyName', 'bornOn', 'gender', 'passportNumber', 'passportExpiry'] as const;

/** A product's requirements for one case: minus those the rule drops, plus the library items it adds. */
export function effectiveReqs(p: VisaProduct, over: Rule['over'] | null): ProductReq[] {
  const drop = new Set(over?.removeReqs ?? []);
  const kept = p.reqs.filter((r) => !drop.has(r.key) && !(r.reqId && drop.has(r.reqId)));
  const extra = (over?.addReqs ?? []).filter((id) => !kept.some((r) => r.reqId === id)).map((id): ProductReq => ({
    key: `add-${id}`, reqId: id, own: null, required: true, hidden: false, section: '', label: '', help: '', min: '', max: '', pattern: '',
  }));
  return [...kept, ...extra];
}
export const ageOn = (bornOn: string, on: string): number | null => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(bornOn) || !/^\d{4}-\d{2}-\d{2}$/.test(on)) return null;
  const [y1, m1, d1] = bornOn.split('-').map(Number), [y2, m2, d2] = on.split('-').map(Number);
  return y2 - y1 - (m2 < m1 || (m2 === m1 && d2 < d1) ? 1 : 0);
};
export const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
export function travellerCtx(r: Pick<VisaRequest, 'passport' | 'residence' | 'purpose' | 'travelDate' | 'returnDate' | 'travellers'>, t: VTraveller, today: string): FormCtx {
  return {
    age: ageOn(t.bornOn, r.travelDate || today), gender: t.gender, nationality: r.passport, residence: r.residence, purpose: r.purpose,
    stayDays: r.returnDate && r.travelDate ? daysBetween(r.travelDate, r.returnDate) : null, travellers: r.travellers.length,
    daysToTravel: r.travelDate ? daysBetween(today, r.travelDate) : null,
  };
}
/** The answer to a form item: from the traveller's profile when the requirement is linked to one, else typed in. */
export function answerOf(it: FormItem, t: VTraveller | null, r: Pick<VisaRequest, 'answers' | 'passport'>): string {
  if (it.def.scope === 'request' || !t) return r.answers[it.key] ?? '';
  if (it.def.profileField === 'nationality') return r.passport;
  if ((PROFILE_KEYS as readonly string[]).includes(it.def.profileField)) return String(t[it.def.profileField as (typeof PROFILE_KEYS)[number]] ?? '');
  return t.answers[it.key] ?? '';
}
/** Answers keyed by requirement for conditions: profile-linked items read the profile. */
export function answerMap(items: FormItem[], t: VTraveller | null, r: Pick<VisaRequest, 'answers' | 'passport'>) {
  return Object.fromEntries(items.map((i) => [i.key, answerOf(i, t, r)]));
}
export const MIME: Record<string, string[]> = { pdf: ['application/pdf'], jpg: ['image/jpeg'], png: ['image/png'] };
export const MAX_UPLOAD_MB = 4;
