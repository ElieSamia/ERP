import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getPortalCtx } from '@/lib/portal';
import { visaPerms } from '@/lib/constants';
import { visaSettings } from '@/lib/visadb';
import { VisaWizard } from '@/components/VisaWizard';

export default async function NewPortalVisa() {
  const ctx = await getPortalCtx();
  if (!ctx) redirect('/portal/login');
  if (ctx.side !== 'customer' || visaPerms(ctx.perms).visas !== 'create') return <div className="empty">Your access doesn’t include sending visa requests.</div>;
  const s = await visaSettings();
  return (
    <>
      <div className="cp"><div className="crumbs"><Link className="crumb" href="/portal/visas">Visa requests</Link><span className="sep">/</span><span>New</span></div></div>
      <VisaWizard base="/api/portal/visas" open="/portal/visas" defaultResidence={s.defaultResidence} />
    </>
  );
}
