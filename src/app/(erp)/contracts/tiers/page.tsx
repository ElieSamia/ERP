import { contractViewer, listTiers } from '@/lib/contractsdb';
import { TiersEditor } from '@/components/ContractTools';

export const dynamic = 'force-dynamic';
export default async function TiersPage() {
  const [tiers, v] = await Promise.all([listTiers(), contractViewer()]);
  return <TiersEditor initial={tiers} readOnly={v.readOnly} />;
}
