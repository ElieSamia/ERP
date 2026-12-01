import { headers } from 'next/headers';
import { appUrl } from '@/lib/mail';
import { listPosts, publishDue } from '@/lib/social';
import Link from 'next/link';
import { db } from '@/lib/db';
import { getSession } from '@/lib/auth';
import { EMPTY_FILTER, getMarketingSettings, reachable, reachableWa, resolveAudience, toAudience, toCampaign } from '@/lib/marketing';
import { fmtDateTime } from '@/lib/constants';
import { Tabs } from '@/components/ListChrome';
import { MarketingConnection } from '@/components/MarketingConnection';

const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : '');

export default async function MarketingPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const user = (await getSession())!;
  const tab = (await searchParams).tab ?? 'campaigns';
  const d = await db();
  const [settings, camps, auds] = await Promise.all([getMarketingSettings(), d.collection('campaigns').find({}).sort({ createdAt: -1 }).limit(200).toArray(), d.collection('audiences').find({}).sort({ name: 1 }).toArray()]);
  const campaigns = camps.map((c) => ({ ...toCampaign(c), audienceName: String(c.audienceName || '') }));
  const audiences = auds.map(toAudience);
  const counts = tab === 'audiences' ? await Promise.all(audiences.map(async (a) => { const m = await resolveAudience({ ...EMPTY_FILTER, ...a.filter }); return { all: m.length, ok: reachable(m).length, wa: reachableWa(m).length }; })) : [];
  // Opening Social posts also sends any scheduled post whose time has passed (in case no scheduler is running).
  if (tab === 'social') await publishDue(await appUrl(`https://${(await headers()).get('host')}`)).catch(() => 0);
  const posts = tab === 'social' ? await listPosts() : [];
  const tabs: [string, string][] = [['campaigns', 'Campaigns'], ['audiences', 'Audiences'], ['social', 'Social posts'], ...(user.role === 'admin' ? [['connection', 'Connection'] as [string, string]] : [])];
  return (
    <>
      <div className="cp">
        <div className="crumbs"><h1 style={{ fontSize: 'inherit' }}>Marketing</h1></div>
        <div className="cp-actions">
          {tab === 'audiences' ? <Link className="btn primary" href="/marketing/audiences/new">New audience</Link> : tab === 'social' ? <Link className="btn primary" href="/marketing/social/new">New post</Link> : <Link className="btn primary" href="/marketing/campaigns/new">New campaign</Link>}
        </div>
        <Tabs base="/marketing" current={tab} items={tabs} />
      </div>
      {tab === 'social' && (posts.length === 0 ? <div className="empty">No posts yet. Write one once and publish it to Facebook and Instagram, now or at a time you choose.</div> : (
        <div className="table-wrap"><table>
          <thead><tr><th>When</th><th>Post</th><th>Channels</th><th>Status</th></tr></thead>
          <tbody>{posts.map((p) => (
            <tr key={p.id}><td style={{ whiteSpace: 'nowrap' }}>{p.publishedAt ? fmtDateTime(p.publishedAt) : p.scheduledAt ? fmtDateTime(p.scheduledAt) : <span className="muted">Draft</span>}</td>
              <td><Link href={`/marketing/social/${p.id}`}><strong>{(p.text || '(picture only)').slice(0, 90)}{p.text.length > 90 ? '…' : ''}</strong></Link>{p.media && <span className="muted" style={{ display: 'block', fontSize: 12.5 }}>With a picture</span>}</td>
              <td>{p.channels.map((c) => { const r = p.results[c]; return <span key={c} className={`badge ${r ? (r.ok ? 'b-green' : 'b-red') : ''}`} style={{ marginRight: 4 }}>{({ facebook: 'Facebook', instagram: 'Instagram', threads: 'Threads', x: 'X' } as Record<string, string>)[c]}{r ? (r.ok ? ' ✓' : ' ✗') : ''}</span>; })}</td>
              <td><span className={`badge ${{ published: 'b-green', partial: 'b-amber', failed: 'b-red', scheduled: 'b-blue', publishing: 'b-amber', draft: '' }[p.status]}`}>{{ published: 'Published', partial: 'Partly published', failed: 'Failed', scheduled: 'Scheduled', publishing: 'Publishing', draft: 'Draft' }[p.status]}</span></td></tr>))}
          </tbody></table></div>
      ))}
      {!settings.provider && tab !== 'connection' && <p className="banner">Campaigns need Mailchimp or Brevo. {user.role === 'admin' ? <Link href="/marketing?tab=connection">Connect one</Link> : 'Ask an administrator to connect one'}; you can prepare audiences and drafts meanwhile.</p>}
      {tab === 'campaigns' && (campaigns.length === 0 ? <div className="empty">No campaigns yet. Create an audience, then a campaign: an offer, a newsletter or a seasonal announcement.</div> : (
        <div className="table-wrap"><table>
          <thead><tr><th>Campaign</th><th>Audience</th><th>Status</th><th>Sent</th><th className="num">Recipients</th><th className="num">Opened</th><th className="num">Clicked</th></tr></thead>
          <tbody>{campaigns.map((c) => (
            <tr key={c.id}><td><Link href={`/marketing/campaigns/${c.id}`}><strong>{c.name}</strong></Link><span className="muted" style={{ display: 'block', fontSize: 13 }}>{c.channel === 'whatsapp' ? `WhatsApp · ${c.waTemplate}` : c.subject}</span></td>
              <td>{c.audienceName || audiences.find((a) => a.id === c.audienceId)?.name || ''}</td>
              <td><span className={`badge ${c.status === 'sent' ? 'b-green' : c.status === 'scheduled' ? 'b-accent' : ''}`}>{c.status === 'sent' ? 'Sent' : c.status === 'scheduled' ? 'Scheduled' : 'Draft'}</span>{c.error && c.status === 'draft' && <span className="badge b-red" style={{ marginLeft: 4 }}>Failed</span>}</td>
              <td>{c.status === 'scheduled' ? fmtDateTime(c.scheduledAt) : c.sentAt ? fmtDateTime(c.sentAt) : ''}</td>
              <td className="num">{c.recipients || ''}</td><td className="num">{c.stats ? pct(c.stats.opens, c.stats.delivered) : ''}</td><td className="num">{c.stats ? pct(c.stats.clicks, c.stats.delivered) : ''}</td></tr>))}
          </tbody></table></div>
      ))}
      {tab === 'audiences' && (audiences.length === 0 ? <div className="empty">No audiences yet. An audience is a saved filter, such as “Agencies in Lebanon” or “Customers who went to Dubai”.</div> : (
        <div className="table-wrap"><table>
          <thead><tr><th>Audience</th><th>Description</th><th className="num">Contacts</th><th className="num">Email offers</th><th className="num">WhatsApp offers</th></tr></thead>
          <tbody>{audiences.map((a, i) => <tr key={a.id}><td><Link href={`/marketing/audiences/${a.id}`}><strong>{a.name}</strong></Link></td><td className="muted">{a.desc}</td><td className="num">{counts[i]?.all}</td><td className="num">{counts[i]?.ok}</td><td className="num">{counts[i]?.wa}</td></tr>)}</tbody>
        </table></div>
      ))}
      {tab === 'connection' && user.role === 'admin' && <MarketingConnection initial={settings} />}
    </>
  );
}
