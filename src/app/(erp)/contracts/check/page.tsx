import { db } from '@/lib/db';
import { listSuppliers } from '@/lib/bookings';
import { RateCheck } from '@/components/ContractTools';

export const dynamic = 'force-dynamic';
export default async function RateCheckPage() {
  const [suppliers, cs] = await Promise.all([listSuppliers(), (await db()).collection('contacts').find({ type: { $in: ['agency', 'corporate'] } }, { projection: { name: 1, type: 1 } }).sort({ name: 1 }).limit(2000).toArray()]);
  return <RateCheck suppliers={suppliers} clients={cs.map((c) => ({ id: String(c._id), name: String(c.name), type: String(c.type) }))} />;
}
