import { notFound, redirect } from 'next/navigation';
import { ObjectId } from 'mongodb';
import { getPortalCtx } from '@/lib/portal';
import { visaPerms } from '@/lib/constants';
import { canEditVR, canSeeVR, getVR, toVR } from '@/lib/visareq';
import { detail } from '@/lib/visareqroutes';
import { VisaRequestEditor } from '@/components/VisaRequestEditor';

export default async function PortalVisa({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await getPortalCtx();
  if (!ctx) redirect('/portal/login');
  const { id } = await params;
  if (!ObjectId.isValid(id)) notFound();
  const raw = await getVR(id).catch(() => null);
  if (!raw) notFound();
  const r = toVR(raw);
  const w = { userId: ctx.userId, name: ctx.name, contactId: ctx.contactId, contactName: ctx.contactName, perms: ctx.perms };
  if (ctx.side !== 'customer' || !canSeeVR(w, r)) notFound();
  const v = visaPerms(ctx.perms);
  const cancel = v.visas === 'create' && (r.createdById === ctx.userId || ctx.perms.scope === 'account' || v.approve === 'yes');
  return <VisaRequestEditor initial={await detail(r, true)} base="/api/portal/visas" mode="portal" can={{ edit: canEditVR(w, r), approve: v.approve === 'yes', cancel }} />;
}
