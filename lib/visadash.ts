import { db } from './db';
import { VR, toVR } from './visareq';
import { APPLY_VIA, VR_STATES, viaOf, type VisaRequest } from './visa';

/** The visa dashboard: every request from every client (B2B portal, prepared by our team, individual customers), filtered. */
export type DashFilter = { f?: string; channel?: string; client?: string; dest?: string; from?: string; to?: string; q?: string; assigned?: string };
export const channelOf = (r: VisaRequest) => (r.contactType === 'customer' ? 'b2c' : r.source === 'portal' ? 'portal' : 'staff');
export const CHANNELS: [string, string][] = [['portal', 'B2B portal'], ['staff', 'B2B, prepared by our team'], ['b2c', 'Individual customer (B2C)']];
/**
 * The status chips, built from the status list so a renamed or new status shows here by itself. “Applied” also
 * splits by how it was applied for (online, at the embassy, through a provider).
 */
const FIRST = ['submitted', 'review', 'info', 'process', 'done', 'approval', 'draft', 'cancelled'];
const CHIP_LABEL: Record<string, string> = { submitted: 'New, to accept', approval: 'Waiting for agency approval', draft: 'Drafts' };
const VIA_CHIP: Record<string, string> = { online: 'Applied online', embassy: 'Applied at the embassy', provider: 'Sent to provider' };
type Group = [string, string, (r: VisaRequest) => boolean];
export const STATUS_GROUPS: Group[] = [
  ['open', 'Open', (r) => ['submitted', 'review', 'info', 'process'].includes(r.status)],
  ...[...FIRST, ...VR_STATES.map(([k]) => k).filter((k) => !FIRST.includes(k))].flatMap((k): Group[] => {
    const label = CHIP_LABEL[k] ?? VR_STATES.find(([x]) => x === k)?.[1] ?? k;
    const g: Group = [k, label, (r) => r.status === k];
    return k === 'process' ? [g, ...APPLY_VIA.map(([v]): Group => [`via-${v}`, VIA_CHIP[v], (r) => r.status === 'process' && viaOf(r) === v])] : [g];
  }),
  ['all', 'All', () => true],
];
export async function dashboard(x: DashFilter) {
  const all = (await (await db()).collection(VR).find({}).sort({ createdAt: -1 }).limit(5000).toArray()).map(toVR);
  const q = (x.q ?? '').trim().toLowerCase();
  const day = (r: VisaRequest) => (r.status !== 'draft' && r.submittedAt ? r.submittedAt : r.createdAt).slice(0, 10);
  const base = all.filter((r) => (!x.channel || channelOf(r) === x.channel) && (!x.assigned || r.assignedId === x.assigned) && (!x.client || r.contactId === x.client) && (!x.dest || r.destId === x.dest)
    && (!x.from || day(r) >= x.from) && (!x.to || day(r) <= x.to)
    && (!q || [r.ref, r.contactName, r.productName, r.destName, r.leadRef, ...r.travellers.flatMap((t) => [t.givenName, t.familyName, `${t.givenName} ${t.familyName}`, t.passportNumber])].some((v) => v?.toLowerCase().includes(q))));
  const grp = STATUS_GROUPS.find(([k]) => k === (x.f || 'all')) ?? STATUS_GROUPS[STATUS_GROUPS.length - 1];
  const rows = base.filter(grp[2]);
  const month = new Date().toISOString().slice(0, 7);
  const sent = (r: VisaRequest) => !['draft', 'cancelled'].includes(r.status);
  const thisMonth = all.filter((r) => !['draft', 'approval', 'cancelled'].includes(r.status) && r.submittedAt.startsWith(month));
  const value = (rs: VisaRequest[]) => Math.round(rs.reduce((a, r) => a + (r.price?.total ?? 0), 0) * 100) / 100;
  const tally = (key: (r: VisaRequest) => [string, string]) => {
    const m = new Map<string, { id: string; name: string; n: number; travellers: number; value: number }>();
    for (const r of base.filter(sent)) { const [id, name] = key(r); const e = m.get(id) ?? { id, name, n: 0, travellers: 0, value: 0 }; e.n++; e.travellers += r.travellers.length; e.value += r.price?.total ?? 0; m.set(id, e); }
    return [...m.values()].sort((a, b) => b.n - a.n).slice(0, 8);
  };
  return {
    rows, counts: Object.fromEntries(STATUS_GROUPS.map(([k, , f]) => [k, base.filter(f).length])),
    kpi: {
      withUs: all.filter((r) => r.status === 'submitted').length, approval: all.filter((r) => r.status === 'approval').length, drafts: all.filter((r) => r.status === 'draft').length,
      via: Object.fromEntries(APPLY_VIA.map(([v]) => [v, all.filter((r) => r.status === 'process' && viaOf(r) === v).length])) as Record<string, number>,
      review: all.filter((r) => r.status === 'review').length, info: all.filter((r) => r.status === 'info').length, process: all.filter((r) => r.status === 'process').length,
      doneMonth: all.filter((r) => r.status === 'done' && r.closedAt.startsWith(month)).length,
      approvedMonth: all.filter((r) => r.status === 'done' && r.closedAt.startsWith(month)).reduce((a, r) => a + Object.values(r.outcomes).filter((o) => o.result === 'approved').length, 0),
      month: thisMonth.length, monthValue: value(thisMonth), monthTravellers: thisMonth.reduce((a, r) => a + r.travellers.length, 0),
      b2b: thisMonth.filter((r) => r.contactType !== 'customer').length, b2c: thisMonth.filter((r) => r.contactType === 'customer').length,
    },
    byDest: tally((r) => [r.destId, r.destName]), byClient: tally((r) => [r.contactId, r.contactName]),
    clients: [...new Map(all.map((r) => [r.contactId, r.contactName])).entries()].sort((a, b) => a[1].localeCompare(b[1])),
    staff: [...new Map(all.filter((r) => r.assignedId).map((r) => [r.assignedId, r.assignedName])).entries()],
    dests: [...new Map(all.map((r) => [r.destId, r.destName])).entries()].sort((a, b) => a[1].localeCompare(b[1])),
  };
}
