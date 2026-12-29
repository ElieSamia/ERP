/**
 * Contracts (phase 12): provider and DMC rate contracts, and sub-agent agreements. Types and the pricing engine,
 * safe in the browser. A contract only suggests: everything it fills on a booking line stays editable there.
 */
import { r2, type MarkupType, type ServiceType } from './constants';

/* ---------- sub-agent agreements ---------- */
export type TierMarkup = { markup: number; markupType: MarkupType };
/** A price tier: the markup per service type ('all' = any other). */
export type Tier = { id: string; name: string; markups: Partial<Record<ServiceType | 'all', TierMarkup>> };
/**
 * A rule on one agency's agreement for a product, a supplier or a service type: a markup on your net (% or a fixed
 * fee in USD), or a commission on your public (B2C) price, earned when the agency's invoice is paid.
 */
export type AgreementRule = {
  id: string; productId: string; productName: string; supplierId: string; supplierName: string; type: ServiceType | '';
  model: 'markup' | 'commission'; markup: number; markupType: MarkupType; note: string;
};
export const RULE_HOW = [['percent', 'Markup on net (%)'], ['amount', 'Fixed fee (USD)'], ['commission', 'Commission on public price (%)']] as const;
export type Agreement = {
  contactId: string; tierId: string; rules: AgreementRule[]; paymentDays: number | null; depositPct: number | null;
  validFrom: string; validTo: string; notes: string; version: number; updatedAt: string; updatedBy: string;
  docs: { id: string; name: string; size: number; type: string; at: string; by: string }[];
};
export const EMPTY_AGREEMENT: Omit<Agreement, 'contactId'> = { tierId: '', rules: [], paymentDays: null, depositPct: null, validFrom: '', validTo: '', notes: '', version: 0, updatedAt: '', updatedBy: '', docs: [] };
/** What the booking form needs to price a client's services. */
export type Terms = { tierName: string; tier: Tier | null; rules: AgreementRule[] };

/**
 * The markup for a new service: a rule for the product, then a rule for its type, then the tier's markup for the
 * type, then the tier's “all”, then the channel default. A product with its own pricing keeps it unless a rule names it.
 */
export function markupFor(terms: Terms | null, dflt: TierMarkup, x: { type: string; productId?: string; supplierId?: string; productOwn?: TierMarkup | null }, pub?: TierMarkup): TierMarkup & { from: string; commissionPct: number } {
  const r = terms?.rules ?? [];
  // A commission rule sells at your public (B2C) price and records the agency's commission on it.
  const apply = (k: AgreementRule, from: string) => (k.model === 'commission'
    ? { ...(pub ?? dflt), commissionPct: k.markup, from: `${from}, commission` }
    : { markup: k.markup, markupType: k.markupType, commissionPct: 0, from });
  const byProduct = x.productId ? r.find((k) => k.productId === x.productId) : undefined;
  if (byProduct) return apply(byProduct, `agreement: ${byProduct.productName || 'product'}`);
  const bySupplier = x.supplierId ? r.find((k) => !k.productId && k.supplierId === x.supplierId && (!k.type || k.type === x.type)) : undefined;
  if (bySupplier) return apply(bySupplier, `agreement: ${bySupplier.supplierName || 'supplier'}`);
  if (x.productOwn) return { ...x.productOwn, commissionPct: 0, from: 'product' };
  const byType = r.find((k) => !k.productId && !k.supplierId && k.type === x.type);
  if (byType) return apply(byType, 'agreement');
  const t = terms?.tier?.markups;
  const tm = t?.[x.type as ServiceType] ?? t?.all;
  if (tm) return { ...tm, commissionPct: 0, from: `${terms!.tierName} tier` };
  return { ...dflt, commissionPct: 0, from: 'channel' };
}
/** The agency's commission on a line: a share of its selling price before VAT. */
export const commissionOf = (sellPrice: number, pct: number | undefined) => (pct ? r2(sellPrice * pct / 100) : 0);

/* ---------- provider contracts ---------- */
export const CONTRACT_STATES = [['draft', 'Draft'], ['active', 'Active'], ['suspended', 'Suspended'], ['expired', 'Expired']] as const;
export type ContractStatus = (typeof CONTRACT_STATES)[number][0];
export const CONTRACT_BADGE: Record<ContractStatus, string> = { draft: '', active: 'b-green', suspended: 'b-amber', expired: 'b-red' };
export const RATE_PER = [
  ['room-night', 'Room per night'], ['person-night', 'Person per night'], ['unit-night', 'Unit per night'], ['person', 'Person (once)'], ['unit', 'Unit or vehicle (once)'],
] as const;
export type RatePer = (typeof RATE_PER)[number][0];
export const MEALS = [['', '—'], ['RO', 'Room only'], ['BB', 'Bed & breakfast'], ['HB', 'Half board'], ['FB', 'Full board'], ['AI', 'All inclusive']] as const;
export const SUPP_PER = [['night', 'per room/unit per night'], ['stay', 'per stay'], ['person', 'per person'], ['person-night', 'per person per night']] as const;
export type SuppPer = (typeof SUPP_PER)[number][0];

export type Season = { id: string; name: string; from: string; to: string };
/** One season's prices on a rate line; which ones are used depends on how the line is priced. */
export type SeasonPrice = { sgl: number | null; dbl: number | null; tpl: number | null; adult: number | null; child: number | null; unit: number | null };
export const EMPTY_PRICE: SeasonPrice = { sgl: null, dbl: null, tpl: null, adult: null, child: null, unit: null };
export type Supplement = { id: string; name: string; amount: number; per: SuppPer; mandatory: boolean; from: string; to: string };
export type RateLine = {
  id: string; type: ServiceType; name: string; meal: string; per: RatePer; minNights: number;
  /** Season id → prices. Seasons with names repeated (two High periods) share one name but have their own id. */
  prices: Record<string, SeasonPrice>; supplements: Supplement[]; notes: string;
};
export type ChildBand = { from: number; to: number; pct: number };
export type Contract = {
  id: string; ref: string; name: string; providerId: string; providerName: string; providerRef: string; destination: string;
  currency: string; /** USD for one unit of the contract currency, used when pricing (editable per booking). */ fxRate: number;
  travelFrom: string; travelTo: string; bookFrom: string; bookTo: string; markets: string;
  basis: 'net' | 'gross'; commissionPct: number; taxesNote: string;
  seasons: Season[]; blackouts: { from: string; to: string; note: string }[]; childBands: ChildBand[];
  /** Free cancellation until this many days before arrival; null = non-refundable. */ freeCancelDays: number | null; cancelText: string;
  depositPct: number; /** Balance due this many days before arrival (or null: credit after the service). */ balanceDays: number | null; creditDays: number | null;
  lines: RateLine[]; status: ContractStatus; version: number; previousId: string; notes: string;
  docs: { id: string; name: string; size: number; type: string; at: string; by: string }[];
  createdAt: string; updatedAt: string; updatedBy: string;
};

const DAY = 864e5;
export const addDays = (d: string, n: number) => new Date(Date.parse(d + 'T00:00:00Z') + n * DAY).toISOString().slice(0, 10);
export const daysBetween = (a: string, b: string) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / DAY);
export const isNightly = (p: RatePer) => p === 'room-night' || p === 'person-night' || p === 'unit-night';
export const seasonOn = (c: Pick<Contract, 'seasons'>, d: string) => c.seasons.find((s) => s.from && s.to && s.from <= d && d <= s.to);
/** Contract status as it stands today: an active contract past its travel window reads as expired. */
export const statusNow = (c: Pick<Contract, 'status' | 'travelTo'>, today = new Date().toISOString().slice(0, 10)): ContractStatus =>
  c.status === 'active' && c.travelTo && c.travelTo < today ? 'expired' : c.status;

export type PriceQuery = { lineId: string; from: string; to: string; adults: number; childAges: number[]; units: number; supplementIds: string[]; bookingDate: string; fxRate?: number };
export type PriceResult = {
  ok: boolean; errors: string[]; warnings: string[];
  rows: { label: string; amount: number }[]; /** In the contract's currency. */ total: number; gross: number;
  currency: string; fxRate: number; costUSD: number; nights: number; cancelBy: string; payBy: string; desc: string; type: ServiceType;
};

/** One adult's share of a room (for child percentages on room prices): the double price split in two. */
const adultShare = (p: SeasonPrice) => (p.dbl != null ? p.dbl / 2 : p.sgl != null ? p.sgl : null);

/**
 * Prices one rate line for given dates and travellers, night by night across seasons. Returns the net in the
 * contract's currency and in USD, the free-cancellation deadline and the supplier payment date, and what to
 * check before selling (warnings). Nothing here is final: the booking line stays editable.
 */
export function priceLine(c: Contract, q: PriceQuery): PriceResult {
  const errors: string[] = [], warnings: string[] = [], rows: { label: string; amount: number }[] = [];
  const line = c.lines.find((l) => l.id === q.lineId);
  const fx = q.fxRate && q.fxRate > 0 ? q.fxRate : c.fxRate || 1;
  const base = { currency: c.currency, fxRate: fx, nights: 0, cancelBy: '', payBy: '', desc: '', type: (line?.type ?? 'hotel') as ServiceType };
  if (!line) return { ok: false, errors: ['Choose a rate line.'], warnings, rows, total: 0, gross: 0, costUSD: 0, ...base };
  const adults = Math.max(0, Math.floor(q.adults || 0)), kids = q.childAges.filter((a) => Number.isFinite(a)), units = Math.max(1, Math.floor(q.units || 1));
  if (!q.from) errors.push('Set the start date.');
  const nightly = isNightly(line.per);
  const end = nightly ? q.to : q.from;
  if (nightly && (!q.to || q.to <= q.from)) errors.push('Set an end date after the start date.');
  if (adults + kids.length < 1) errors.push('Add at least one traveller.');
  if (errors.length) return { ok: false, errors, warnings, rows, total: 0, gross: 0, costUSD: 0, ...base };

  const st = statusNow(c);
  if (st !== 'active') warnings.push(`This contract is ${st}.`);
  if (c.travelFrom && q.from < c.travelFrom || c.travelTo && (nightly ? addDays(end, -1) : q.from) > c.travelTo) warnings.push('The dates are outside the contract’s travel window.');
  if (q.bookingDate && (c.bookFrom && q.bookingDate < c.bookFrom || c.bookTo && q.bookingDate > c.bookTo)) warnings.push('Today is outside the contract’s booking window.');
  const nights = nightly ? daysBetween(q.from, end) : 0;
  if (nightly && line.minNights && nights < line.minNights) warnings.push(`Minimum stay is ${line.minNights} nights.`);
  if (c.freeCancelDays == null) warnings.push('Non-refundable rate.');

  // Children: priced by band (percentage of an adult), or at the season's child price when the contract gives one.
  const band = (age: number) => c.childBands.find((b) => age >= b.from && age <= b.to);
  for (const a of kids) if (!band(a) && !c.childBands.length) { /* no bands: child price or adult price below */ } else if (!band(a)) warnings.push(`No child band covers age ${a}: priced as an adult.`);
  const kidCost = (p: SeasonPrice, adultRate: number | null, a: number) => {
    const b = band(a);
    if (!b) return adultRate;
    if (b.pct === 0) return 0;
    if (p.child != null && b.pct === 100) return p.child;
    return adultRate == null ? null : adultRate * b.pct / 100;
  };

  const dates = nightly ? Array.from({ length: nights }, (_, i) => addDays(q.from, i)) : [q.from];
  let total = 0;
  const bySeason = new Map<string, { n: number; amount: number }>();
  for (const d of dates) {
    const bo = c.blackouts.find((b) => b.from <= d && d <= b.to);
    if (bo) { errors.push(`${d}: blackout${bo.note ? ` (${bo.note})` : ''}.`); continue; }
    const s = seasonOn(c, d);
    if (!s) { errors.push(`${d}: no season covers this date.`); continue; }
    const p = { ...EMPTY_PRICE, ...(line.prices[s.id] ?? {}) };
    let amt: number | null = 0;
    if (line.per === 'room-night') {
      const perRoom = Math.ceil(adults / units);
      const roomRate = perRoom <= 1 ? p.sgl : perRoom === 2 ? p.dbl : perRoom === 3 ? p.tpl : null;
      if (roomRate == null) { errors.push(`${s.name}: no ${perRoom <= 1 ? 'single' : perRoom === 2 ? 'double' : perRoom === 3 ? 'triple' : `${perRoom}-adult`} price.`); continue; }
      amt = roomRate * units;
      const share = adultShare(p);
      for (const a of kids) { const k = p.child != null && !c.childBands.length ? p.child : kidCost(p, share, a); if (k == null) { errors.push(`${s.name}: no price for a child aged ${a}.`); amt = null; break; } amt += k; }
    } else if (line.per === 'person-night' || line.per === 'person') {
      if (p.adult == null) { errors.push(`${s.name}: no adult price.`); continue; }
      amt = p.adult * adults;
      for (const a of kids) { const k = p.child != null && !c.childBands.length ? p.child : kidCost(p, p.adult, a); if (k == null) { errors.push(`${s.name}: no price for a child aged ${a}.`); amt = null; break; } amt += k; }
    } else {
      if (p.unit == null) { errors.push(`${s.name}: no unit price.`); continue; }
      amt = p.unit * units;
    }
    if (amt == null) continue;
    total += amt;
    const g = bySeason.get(s.name) ?? { n: 0, amount: 0 };
    bySeason.set(s.name, { n: g.n + 1, amount: g.amount + amt });
  }
  for (const [name, g] of bySeason) rows.push({ label: nightly ? `${name}: ${g.n} night${g.n === 1 ? '' : 's'}` : name, amount: r2(g.amount) });

  // Supplements: the mandatory ones whose dates touch the stay, and the ones chosen.
  const pax = adults + kids.length;
  for (const sp of line.supplements) {
    const inRange = (d: string) => (!sp.from || d >= sp.from) && (!sp.to || d <= sp.to);
    const hit = dates.filter(inRange);
    if (!hit.length || !(sp.mandatory || q.supplementIds.includes(sp.id))) continue;
    const n = sp.per === 'night' ? hit.length * units : sp.per === 'stay' ? 1 : sp.per === 'person' ? pax : hit.length * pax;
    const amt = r2(sp.amount * n);
    total += amt;
    rows.push({ label: `${sp.name}${sp.mandatory ? ' (mandatory)' : ''}`, amount: amt });
  }

  total = r2(total);
  const gross = total;
  if (c.basis === 'gross' && c.commissionPct) {
    const com = r2(gross * c.commissionPct / 100);
    rows.push({ label: `Your commission ${c.commissionPct}%`, amount: -com });
    total = r2(gross - com);
  }
  const lastDay = nightly ? end : q.from;
  const cancelBy = c.freeCancelDays == null ? '' : addDays(q.from, -c.freeCancelDays);
  const payBy = c.balanceDays != null ? addDays(q.from, -c.balanceDays) : c.creditDays != null ? addDays(lastDay, c.creditDays) : '';
  if (cancelBy && q.bookingDate && cancelBy < q.bookingDate) warnings.push('Free cancellation has already passed for these dates.');
  const who = [adults ? `${adults} adult${adults === 1 ? '' : 's'}` : '', kids.length ? `${kids.length} child${kids.length === 1 ? '' : 'ren'} (${kids.join(', ')})` : ''].filter(Boolean).join(', ');
  const unitWord = line.per === 'room-night' ? `${units} room${units === 1 ? '' : 's'}` : line.per === 'unit' || line.per === 'unit-night' ? `${units} unit${units === 1 ? '' : 's'}` : '';
  const desc = [line.name, line.meal, nightly ? `${nights} night${nights === 1 ? '' : 's'}` : '', unitWord, who].filter(Boolean).join(' · ');
  return {
    ok: !errors.length, errors, warnings, rows, total, gross, currency: c.currency, fxRate: fx, costUSD: r2(total * fx), nights,
    cancelBy, payBy, desc: `${c.providerName ? `${c.providerName}: ` : ''}${desc}`, type: line.type,
  };
}
