import { notFound } from 'next/navigation';
import { listSuppliers } from '@/lib/bookings';
import { contractViewer, getContract, usedBy } from '@/lib/contractsdb';
import { ContractEditor } from '@/components/ContractEditor';

export const dynamic = 'force-dynamic';
export default async function ContractPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const c = await getContract(id).catch(() => null);
  if (!c) notFound();
  const [suppliers, v, bookings] = await Promise.all([listSuppliers(), contractViewer(), usedBy(id)]);
  return <ContractEditor key={c.updatedAt} initial={c} suppliers={suppliers} bookings={bookings} readOnly={v.readOnly} />;
}
