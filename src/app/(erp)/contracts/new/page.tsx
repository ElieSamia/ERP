import { listSuppliers } from '@/lib/bookings';
import { contractViewer } from '@/lib/contractsdb';
import { ContractEditor } from '@/components/ContractEditor';

export const dynamic = 'force-dynamic';
export default async function NewContractPage() {
  const [suppliers, v] = await Promise.all([listSuppliers(), contractViewer()]);
  return <ContractEditor suppliers={suppliers} readOnly={v.readOnly} />;
}
