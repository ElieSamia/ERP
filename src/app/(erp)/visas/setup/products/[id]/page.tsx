import { notFound } from 'next/navigation';
import { ObjectId } from 'mongodb';
import { VisaProductForm } from '@/components/VisaProductForm';
import { getDest, getProduct, listLibrary } from '@/lib/visadb';
import { listAgencies, visaViewer } from '@/lib/visapage';
import { listSuppliers } from '@/lib/bookings';
import { listUsers } from '@/lib/queries';
import { listRoles } from '@/lib/roles';

export const dynamic = 'force-dynamic';

/** A visa product: /visas/setup/products/<id>, or /visas/setup/products/new?dest=<destination id>. */
export default async function VisaProductPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ dest?: string }> }) {
  const { id } = await params;
  const { dest: destQ = '' } = await searchParams;
  const product = id === 'new' ? undefined : ObjectId.isValid(id) ? await getProduct(id).catch(() => null) : null;
  if (product === null) notFound();
  const destId = product?.destId ?? destQ;
  if (!ObjectId.isValid(destId)) notFound();
  const dest = await getDest(destId).catch(() => null);
  if (!dest) notFound();
  const [library, suppliers, agencies, users, roles, v] = await Promise.all([listLibrary(), listSuppliers(), listAgencies(), listUsers(), listRoles(), visaViewer()]);
  return <VisaProductForm key={product?.id ?? 'new'} initial={product ? { ...product, cost: v.costs ? product.cost : 0 } : undefined} dest={{ id: dest.id, name: dest.name }} library={library}
    suppliers={suppliers} agencies={agencies} users={users.map((u) => ({ id: u.id, name: u.name }))} roles={roles.map((r) => ({ id: r.id, name: r.name }))} costs={v.costs} readOnly={v.readOnly} />;
}
