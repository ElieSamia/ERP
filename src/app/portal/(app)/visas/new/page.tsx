import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getPortalCtx } from '@/lib/portal';
import { visaPerms } from '@/lib/constants';
import { listDests, visaSettings } from '@/lib/visadb';
import { VisaWizard } from '@/components/VisaWizard';

export default async function NewPortalVisa() {
  const ctx = await getPortalCtx();
  if (!ctx) redirect('/portal/login');
  if (ctx.side !== 'customer' || visaPerms(ctx.perms).visas !== 'create') return <div className="empty">Your access doesn’t include sending visa requests.</div>;
  const s = await visaSettings();
  const destinations = (await listDests()).filter((x) => x.active).map((x) => ({ id: x.id, name: x.name, region: x.region })).sort((a, b) => a.region.localeCompare(b.region) || a.name.localeCompare(b.name));
  return (
    <>
      <div className="cp"><div className="crumbs"><Link className="crumb" href="/portal/visas">Visa requests</Link><span className="sep">/</span><span>New</span></div></div>
      <VisaWizard base="/api/portal/visas" open="/portal/visas" defaultResidence={s.defaultResidence} destinations={destinations} />
    </>
  );
}
