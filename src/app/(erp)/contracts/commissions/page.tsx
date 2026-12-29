import { contractViewer } from '@/lib/contractsdb';
import { listCommissions, listPayouts } from '@/lib/commissions';
import { getFinance } from '@/lib/finance';
import { CommissionsBoard } from '@/components/ContractTools';

export const dynamic = 'force-dynamic';
export default async function CommissionsPage() {
  const [rows, payouts, fin, v] = await Promise.all([listCommissions(), listPayouts(), getFinance(), contractViewer()]);
  return <CommissionsBoard rows={rows} payouts={payouts} accounts={fin.accounts.map((a) => ({ id: a.id, name: a.name }))} readOnly={v.readOnly} />;
}
