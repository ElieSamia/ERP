import { VisaSetup } from '@/components/VisaSetup';
import { listDests, listGroups, listLibrary, visaSettings } from '@/lib/visadb';
import { listAgencies, visaViewer } from '@/lib/visapage';

export const dynamic = 'force-dynamic';

export default async function VisaSetupPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const { tab = 'destinations' } = await searchParams;
  const [dests, library, groups, settings, agencies, v] = await Promise.all([listDests(), listLibrary(), listGroups(), visaSettings(), listAgencies(), visaViewer()]);
  return <VisaSetup initial={{ dests, library, groups, settings }} tab={tab} agencies={agencies} readOnly={v.readOnly} />;
}
