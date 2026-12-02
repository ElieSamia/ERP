import { notFound } from 'next/navigation';
import { getContact } from '@/lib/queries';
import { ContactForm } from '@/components/ContactForm';
import { BothSidesPanel } from '@/components/BothSidesPanel';
import { db } from '@/lib/db';
import { getSession } from '@/lib/auth';
import { bothSides } from '@/lib/recon';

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
      {both && <BothSidesPanel contactId={c.id} name={c.name} suppliers={suppliers} isAdmin={me?.role === 'admin'} initial={await bothSides(c.id)} />}
    </>
  );
}
