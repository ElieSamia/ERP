import { notFound } from 'next/navigation';
import { getContact } from '@/lib/queries';
import { ContactForm } from '@/components/ContactForm';
import { BothSidesPanel } from '@/components/BothSidesPanel';
import { db } from '@/lib/db';
import { getSession } from '@/lib/auth';
import { bothSides } from '@/lib/recon';
import { VisaApprovalSetting } from '@/components/VisaApprovalSetting';
import { getApproval, VR, toVR } from '@/lib/visareq';
import { VisaRequestList } from '@/components/VisaRequestList';
import Link from 'next/link';
import { accessFor, can } from '@/lib/roles';
import { AgreementPanel } from '@/components/ContractTools';
import { getAgreement, listTiers } from '@/lib/contractsdb';

export default async function ContactPage({ params }: { params: Promise<{ id: string }> }) {
  const c = await getContact((await params).id);
  if (!c) notFound();
  const d = await db();
  const portalUsers = c.portalAccess === 'yes' ? await d.collection('portalUsers').countDocuments({ contactId: c.id, active: { $ne: false } }) : undefined;
  const me = await getSession();
  // An agency that also sells to us: both balances, reconciliation, and merging a duplicate supplier record.
  const both = c.type === 'agency' && c.alsoSupplier;
  const suppliers = both || c.type === 'agency' ? (await d.collection('contacts').find({ type: 'supplier' }, { projection: { name: 1 } }).sort({ name: 1 }).toArray()).map((x) => ({ id: String(x._id), name: String(x.name) })) : [];
  return (
    <>
      <ContactForm key={c.id} initial={c} portalUsers={portalUsers} />
      {(c.type === 'agency' || c.type === 'corporate') && me && can(await accessFor(me.sub, me.role), 'contracts', 'view') && <div style={{ marginTop: 16 }}><AgreementPanel contactId={c.id} initial={await getAgreement(c.id)} tiers={await listTiers()}
        products={(await d.collection('products').find({ active: { $ne: false } }, { projection: { name: 1 } }).sort({ name: 1 }).limit(1000).toArray()).map((x) => ({ id: String(x._id), name: String(x.name) }))}
        suppliers={(await (await import('@/lib/bookings')).listSuppliers())}
        readOnly={!can(await accessFor(me.sub, me.role), 'contracts', 'edit')} /></div>}
      {(c.type === 'agency' || c.type === 'corporate') && c.portalAccess === 'yes' && me && <VisaApprovalSetting endpoint={`/api/visas/approval/${c.id}`} initial={await getApproval(c.id)} who="staff" canEdit={can(await accessFor(me.sub, me.role), 'visas', 'edit')} />}
      {c.type !== 'supplier' && me && can(await accessFor(me.sub, me.role), 'visas', 'view') && await (async () => {
        const rows = (await d.collection(VR).find({ contactId: c.id }).sort({ createdAt: -1 }).limit(10).toArray()).map(toVR);
        return (
          <section className="sheet" style={{ marginTop: 16 }}>
            <div style={{ display: 'flex', alignItems: 'center' }}><h2 style={{ margin: 0 }}>Visa requests</h2>
              {can(await accessFor(me.sub, me.role), 'visas', 'edit') && <Link className="btn" style={{ marginLeft: 'auto' }} href={`/visas/requests/new?contact=${c.id}`}>New visa request</Link>}</div>
            <div style={{ marginTop: 10 }}><VisaRequestList rows={rows} href="/visas/requests" showAgency={false} filters={[]} active="" empty="No visa requests yet." /></div>
            {rows.length === 10 && <Link className="link" href={`/visas?client=${c.id}`}>See all</Link>}
          </section>
        );
      })()}
      {both && <BothSidesPanel contactId={c.id} name={c.name} suppliers={suppliers} isAdmin={me?.role === 'admin'} initial={await bothSides(c.id)} />}
    </>
  );
}
