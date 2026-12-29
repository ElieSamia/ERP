import { getPricing } from '@/lib/bookings';
import { FollowUpPane } from '@/components/FollowUpPane';
import { ObjectId } from 'mongodb';
import { fmtDate } from '@/lib/constants';
import { passportIssues } from '@/lib/passports';
import { accessFor, areaFor, can } from '@/lib/roles';
import Link from 'next/link';
import { db } from '@/lib/db';
import { getCompany } from '@/lib/queries';
import { getSession } from '@/lib/auth';
import { Icon } from '@/components/Icon';
import { weekCount } from '@/lib/calendar';
import type { Db } from 'mongodb';

/**
 * A trip file is active until a set number of days after its departure (Settings → Markups and pricing), whatever
 * its invoicing status. Cancelled files never count; files without any date always count.
 */
async function activeTrips(d: Db) {
  const days = (await getPricing()).activeDays;
  const cutoff = new Date(Date.now() - days * 864e5).toISOString().slice(0, 10);
  const list = await d.collection('bookings').find({ status: { $ne: 'cancelled' } }, { projection: { departDate: 1, returnDate: 1, lines: 1 } }).toArray();
  return list.filter((b) => {
    // The departure date, or the first service date when the booking has none.
    const start = (b.departDate as string) || ([b.returnDate, ...((b.lines as { date?: string; dateTo?: string }[]) || []).flatMap((l) => [l.date, l.dateTo])].filter(Boolean) as string[]).sort()[0];
    return !start || start >= cutoff;
  }).length;
}

export default async function Home() {
  const [company, user, d] = await Promise.all([getCompany(), getSession(), db()]);
  const access = user ? await accessFor(user.sub, user.role) : null;
  const show = (href: string) => { const a = areaFor(href); return !a || !access || can(access, a, 'view'); };
  const today = new Date().toISOString().slice(0, 10);
  // Follow-ups overdue, today and in the coming week, for the side pane.
  const weekEnd = new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10);
  const fuDocs = show('/crm') ? await d.collection('leads').find({ stage: { $nin: ['won', 'lost'] }, followUpDate: { $gt: '', $lte: weekEnd } }).sort({ followUpDate: 1 }).limit(40).toArray() : [];
  const fuNames = new Map((await d.collection('contacts').find({ _id: { $in: fuDocs.map((l) => l.contactId).filter((x) => ObjectId.isValid(String(x))).map((x) => new ObjectId(String(x))) } }, { projection: { name: 1 } }).toArray()).map((c) => [String(c._id), String(c.name)]));
  const leadFus = fuDocs.map((l) => ({ id: String(l._id), title: String(l.title), customer: fuNames.get(String(l.contactId)) ?? '', date: String(l.followUpDate), note: String(l.followUpNote ?? '') }));
  const visaFus = user && show('/visas') ? await (await import('@/lib/visadesk')).visaFollowUps(user, weekEnd) : [];
  const followUps = [...leadFus, ...visaFus].sort((a, b) => a.date.localeCompare(b.date));
  const in90 = new Date(Date.now() + 90 * 864e5).toISOString().slice(0, 10);
  const passports = show('/bookings') ? (await d.collection('bookings').find({ status: { $ne: 'cancelled' }, departDate: { $gte: today, $lte: in90 } }).sort({ departDate: 1 }).limit(200).toArray())
    .flatMap((b) => passportIssues(b).map((i) => ({ id: String(b._id), ref: String(b.ref), depart: String(b.departDate), level: i.level, text: i.text })))
    .sort((a, b) => (a.level === 'expired' ? -1 : 0) - (b.level === 'expired' ? -1 : 0) || a.depart.localeCompare(b.depart)).slice(0, 10) : [];
  const [open, contacts, active] = await Promise.all([
    d.collection('leads').countDocuments({ stage: { $in: ['new', 'qualified', 'quoted'] } }),
    d.collection('contacts').countDocuments(),
    activeTrips(d),
  ]);
  const reqs = await d.collection('requests').countDocuments({ status: { $in: ['submitted', 'review', 'quoted', 'approval', 'accepted'] } });
  const [unpaid, openPOs, draftExp] = await Promise.all([
    d.collection('invoices').countDocuments({ status: 'posted' }),
    d.collection('purchases').countDocuments({ status: { $in: ['draft', 'confirmed', 'billed'] } }),
    d.collection('expenses').countDocuments({ status: 'draft' }),
  ]);
  const [products, week] = await Promise.all([d.collection('products').countDocuments({ active: { $ne: false } }), weekCount()]);
  return (
    <section className="home">
      <h1>{company.name || 'Travel ERP'}</h1>
      <p>Welcome, {user?.name.split(' ')[0]}. Everything here is saved to the database.</p>
      <div className={followUps.length || passports.length || show('/crm') ? 'homegrid' : ''}>
      <div className="apps">
        {show('/crm') && <Link className="app" href="/crm"><span className="ico"><Icon name="crm" /></span><b>CRM</b><span>{open} open opportunities</span></Link>}
        {show('/bookings') && <Link className="app" href="/bookings"><span className="ico"><Icon name="plane" /></span><b>Bookings</b><span>{active} active trip file{active === 1 ? '' : 's'}</span></Link>}
        {show('/invoicing') && <Link className="app" href="/invoicing"><span className="ico"><Icon name="doc" /></span><b>Invoicing</b><span>{unpaid} unpaid invoice{unpaid === 1 ? '' : 's'}</span></Link>}
        {show('/purchasing') && <Link className="app" href="/purchasing"><span className="ico"><Icon name="cart" /></span><b>Purchasing</b><span>{openPOs} open order{openPOs === 1 ? '' : 's'}</span></Link>}
        {show('/rates') && <Link className="app" href="/rates"><span className="ico"><Icon name="search" /></span><b>Rates desk</b><span>Search flights, hotels, transfers and insurance across providers</span></Link>}
        {show('/calendar') && <Link className="app" href="/calendar"><span className="ico"><Icon name="calendar" /></span><b>Calendar</b><span>{week} item{week === 1 ? '' : 's'} in the next 7 days</span></Link>}
        {show('/expenses') && <Link className="app" href="/expenses"><span className="ico"><Icon name="receipt" /></span><b>Expenses</b><span>{draftExp} draft{draftExp === 1 ? '' : 's'} to post</span></Link>}
        {show('/accounting') && <Link className="app" href="/accounting"><span className="ico"><Icon name="ledger" /></span><b>Accounting</b><span>Journal, reports and VAT</span></Link>}
        {show('/b2b') && <Link className="app" href="/b2b"><span className="ico"><Icon name="globe" /></span><b>B2B portal</b><span>{reqs} open request{reqs === 1 ? '' : 's'} from customers</span></Link>}
        {show('/products') && <Link className="app" href="/products"><span className="ico"><Icon name="tag" /></span><b>Products and pricing</b><span>{products} active product{products === 1 ? '' : 's'} in the catalogue</span></Link>}
        {show('/contracts') && <Link className="app" href="/contracts"><span className="ico"><Icon name="doc" /></span><b>Contracts</b><span>Provider and DMC rates, sub-agent agreements and price tiers</span></Link>}
        {show('/visas') && <Link className="app" href="/visas"><span className="ico"><Icon name="passport" /></span><b>Visa requests</b><span>Requests from agencies, and ones your team prepares for them</span></Link>}
        {show('/visas/setup') && <Link className="app" href="/visas/setup"><span className="ico"><Icon name="passport" /></span><b>Visa setup</b><span>Destinations, visa products, requirements and who can apply</span></Link>}
        {show('/whatsapp') && <Link className="app" href="/whatsapp"><span className="ico"><Icon name="chat" /></span><b>WhatsApp</b><span>Conversations with customers and suppliers</span></Link>}
        {show('/marketing') && <Link className="app" href="/marketing"><span className="ico"><Icon name="megaphone" /></span><b>Marketing</b><span>Audiences and email campaigns</span></Link>}
        {show('/reports') && <Link className="app" href="/reports"><span className="ico"><Icon name="chart" /></span><b>Reports</b><span>Sales, margins, customers, destinations and pipeline</span></Link>}
        {show('/contacts') && <Link className="app" href="/contacts"><span className="ico"><Icon name="person" /></span><b>Contacts</b><span>{contacts} customers, agencies and suppliers</span></Link>}
        {show('/settings') && <Link className="app" href="/settings"><span className="ico"><Icon name="gear" /></span><b>Settings</b><span>Company, markups, payments and staff users</span></Link>}
      </div>
      {(show('/crm') || show('/visas') || passports.length > 0) && <FollowUpPane initial={followUps} passports={passports} />}
      </div>
      <div className="homefoot"><span>The clickable prototype stays available at <a href="/prototype.html">/prototype.html</a> as a reference.</span></div>
    </section>
  );
}
