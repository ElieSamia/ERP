import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getPortalCtx } from '@/lib/portal';
import { visaPerms } from '@/lib/constants';
import { portalVisaList } from '@/lib/visareq';
import { VisaRequestList } from '@/components/VisaRequestList';

export default async function PortalVisas({ searchParams }: { searchParams: Promise<{ f?: string }> }) {
  const ctx = await getPortalCtx();
  if (!ctx) redirect('/portal/login');
  const v = visaPerms(ctx.perms);
  if (ctx.side !== 'customer' || v.visas === 'none') return <div className="empty">Your access doesn’t include visa requests.</div>;
  const all = await portalVisaList({ userId: ctx.userId, name: ctx.name, contactId: ctx.contactId, contactName: ctx.contactName, perms: ctx.perms });
  const f = (await searchParams).f || 'all';
  const pick: Record<string, (s: string) => boolean> = { all: (s) => s !== 'cancelled', draft: (s) => s === 'draft', approval: (s) => s === 'approval', submitted: (s) => s === 'submitted', cancelled: (s) => s === 'cancelled' };
  const filters = ([['all', 'Open'], ['draft', 'Drafts'], ['approval', v.approve === 'yes' ? 'Waiting for my approval' : 'Waiting for approval'], ['submitted', 'Sent'], ['cancelled', 'Cancelled']] as [string, string][]).map(([k, l]) => [k, l, all.filter((r) => pick[k](r.status)).length] as [string, string, number]);
  return (
    <>
      <div className="cp">
        <div className="crumbs"><h1 style={{ fontSize: 'inherit' }}>Visa requests</h1></div>
        <div className="cp-actions">{v.visas === 'create' && <Link className="btn primary" href="/portal/visas/new">New visa request</Link>}</div>
      </div>
      <VisaRequestList rows={all.filter((r) => (pick[f] ?? pick.all)(r.status))} href="/portal/visas" showAgency={false} filters={filters} active={f} empty="No visa requests here yet. Use New visa request: choose the passport and residence, and we show the visas we can process." />
    </>
  );
}
