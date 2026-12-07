import { notFound } from 'next/navigation';
import { ObjectId } from 'mongodb';
import { getVR, toVR } from '@/lib/visareq';
import { detail } from '@/lib/visareqroutes';
import { VisaRequestEditor } from '@/components/VisaRequestEditor';
import { ActivityPanel } from '@/components/ActivityPanel';
import { getSession } from '@/lib/auth';
import { accessFor, can } from '@/lib/roles';

export const dynamic = 'force-dynamic';

export default async function VisaRequestPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!ObjectId.isValid(id)) notFound();
  const raw = await getVR(id).catch(() => null);
  if (!raw) notFound();
  const me = await getSession();
  const edit = !!me && can(await accessFor(me.sub, me.role), 'visas', 'edit');
  return (
    <>
      <VisaRequestEditor initial={await detail(toVR(raw))} base="/api/visas" mode="staff" can={{ edit, approve: false, cancel: edit }} />
      <div style={{ marginTop: 16, maxWidth: 520 }}><ActivityPanel model="visarequest" id={id} /></div>
    </>
  );
}
