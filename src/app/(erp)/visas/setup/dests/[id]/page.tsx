import { notFound } from 'next/navigation';
import { ObjectId } from 'mongodb';
import { VisaDestination } from '@/components/VisaDestination';
import { getDest, listDests, listGroups, listLibrary, listProducts, listRules } from '@/lib/visadb';
import { visaViewer } from '@/lib/visapage';

export const dynamic = 'force-dynamic';

export default async function VisaDestPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string }> }) {
  const { id } = await params;
  const { tab = 'products' } = await searchParams;
  if (!ObjectId.isValid(id)) notFound();
  const dest = await getDest(id).catch(() => null);
  if (!dest) notFound();
  const [products, rules, groups, library, all, v] = await Promise.all([listProducts(id), listRules(id), listGroups(), listLibrary(), listDests(), visaViewer()]);
  return <VisaDestination initial={{ dest, products: v.costs ? products : products.map((p) => ({ ...p, cost: 0 })), rules }} groups={groups} library={library} tab={tab}
    readOnly={v.readOnly} others={all.filter((x) => x.id !== id).map((x) => ({ id: x.id, name: x.name }))} />;
}
