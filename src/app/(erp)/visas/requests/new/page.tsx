import Link from 'next/link';
import { ObjectId } from 'mongodb';
import { db } from '@/lib/db';
import { VisaWizard } from '@/components/VisaWizard';
import { listDests, visaSettings } from '@/lib/visadb';

export const dynamic = 'force-dynamic';

/** A request our team prepares: for an agency or corporate account (it appears in their portal) or an individual customer. ?lead= or ?contact= fill in the client. */
export default async function NewVisaRequest({ searchParams }: { searchParams: Promise<{ lead?: string; contact?: string }> }) {
  const { lead: leadId = '', contact: contactQ = '' } = await searchParams;
  const d = await db();
  const lead = ObjectId.isValid(leadId) ? await d.collection('leads').findOne({ _id: new ObjectId(leadId) }) : null;
  const cid = lead ? String(lead.contactId) : contactQ;
  const c = ObjectId.isValid(cid) ? await d.collection('contacts').findOne({ _id: new ObjectId(cid) }, { projection: { name: 1, type: 1 } }) : null;
  const s = await visaSettings();
  const destinations = (await listDests()).filter((x) => x.active).map((x) => ({ id: x.id, name: x.name, region: x.region })).sort((a, b) => a.region.localeCompare(b.region) || a.name.localeCompare(b.name));
  return (
    <>
      <div className="cp"><div className="crumbs"><Link className="crumb" href="/visas">Visa requests</Link><span className="sep">/</span><span>New{lead ? `, from ${lead.ref ?? 'the opportunity'}` : ''}</span></div></div>
      <VisaWizard base="/api/visas" open="/visas/requests" defaultResidence={s.defaultResidence} destinations={destinations}
        staff={{ contact: c && c.type !== 'supplier' ? { id: String(c._id), name: String(c.name), type: String(c.type) } : null, leadId: lead ? String(lead._id) : '', leadRef: lead ? String(lead.ref ?? '') : '' }} />
    </>
  );
}
