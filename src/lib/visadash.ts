import { db } from './db';
import { VR, toVR } from './visareq';
import type { VisaRequest } from './visa';

/** The visa dashboard: every request from every client (B2B portal, prepared by our team, individual customers), filtered. */
export type DashFilter = { f?: string; channel?: string; client?: string; dest?: string; from?: string; to?: string; q?: string };
export const channelOf = (r: VisaRequest) => (r.contactType === 'customer' ? 'b2c' : r.source === 'portal' ? 'portal' : 'staff');
export const CHANNELS: [string, string][] = [['portal', 'B2B portal'], ['staff', 'B2B, prepared by our team'], ['b2c', 'Individual customer (B2C)']];
export const STATUS_GROUPS: [string, string, (s: string) => boolean][] = [
  ['open', 'With us', (s) => s === 'submitted'], ['approval', 'Waiting for agency approval', (s) => s === 'approval'], ['draft', 'Drafts', (s) => s === 'draft'],
  ['cancelled', 'Cancelled', (s) => s === 'cancelled'], ['all', 'All', () => true],
];
export async function dashboard(x: DashFilter) {
  const all = (await (await db()).collection(VR).find({}).sort({ createdAt: -1 }).limit(5000).toArray()).map(toVR);
  const q = (x.q ?? '').trim().toLowerCase();
  const day = (r: VisaRequest) => (r.status !== 'draft' && r.submittedAt ? r.submittedAt : r.createdAt).slice(0, 10);
  const base = all.filter((r) => (!x.channel || channelOf(r) === x.channel) && (!x.client || r.contactId === x.client) && (!x.dest || r.destId === x.dest)
    && (!x.from || day(r) >= x.from) && (!x.to || day(r) <= x.to)
    && (!q || [r.ref, r.contactName, r.productName, r.destName, r.leadRef, ...r.travellers.flatMap((t) => [t.givenName, t.familyName, `${t.givenName} ${t.familyName}`, t.passportNumber])].some((v) => v?.toLowerCase().includes(q))));
  const grp = STATUS_GROUPS.find(([k]) => k === (x.f || 'all')) ?? STATUS_GROUPS[4];
  const rows = base.filter((r) => grp[2](r.status));
  const month = new Date().toISOString().slice(0, 7);
  const sent = (r: VisaRequest) => r.status === 'submitted' || r.status === 'approval';
  const thisMonth = all.filter((r) => r.status === 'submitted' && r.submittedAt.startsWith(month));
  const value = (rs: VisaRequest[]) => Math.round(rs.reduce((a, r) => a + (r.price?.total ?? 0), 0) * 100) / 100;
  const tally = (key: (r: VisaRequest) => [string, string]) => {
    const m = new Map<string, { id: string; name: string; n: number; travellers: number; value: number }>();
    for (const r of base.filter(sent)) { const [id, name] = key(r); const e = m.get(id) ?? { id, name, n: 0, travellers: 0, value: 0 }; e.n++; e.travellers += r.travellers.length; e.value += r.price?.total ?? 0; m.set(id, e); }
    return [...m.values()].sort((a, b) => b.n - a.n).slice(0, 8);
  };
  return {
    rows, counts: Object.fromEntries(STATUS_GROUPS.map(([k, , f]) => [k, base.filter((r) => f(r.status)).length])),
    kpi: {
      withUs: all.filter((r) => r.status === 'submitted').length, approval: all.filter((r) => r.status === 'approval').length, drafts: all.filter((r) => r.status === 'draft').length,
      month: thisMonth.length, monthValue: value(thisMonth), monthTravellers: thisMonth.reduce((a, r) => a + r.travellers.length, 0),
      b2b: thisMonth.filter((r) => r.contactType !== 'customer').length, b2c: thisMonth.filter((r) => r.contactType === 'customer').length,
    },
    byDest: tally((r) => [r.destId, r.destName]), byClient: tally((r) => [r.contactId, r.contactName]),
    clients: [...new Map(all.map((r) => [r.contactId, r.contactName])).entries()].sort((a, b) => a[1].localeCompare(b[1])),
    dests: [...new Map(all.map((r) => [r.destId, r.destName])).entries()].sort((a, b) => a[1].localeCompare(b[1])),
  };
}
