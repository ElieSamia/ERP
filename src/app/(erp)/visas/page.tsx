import Link from 'next/link';
import { countryName } from '@/lib/countries';
import { fmtDate, fmtDateTime, money } from '@/lib/constants';
import { VR_BADGE, VISA_BADGE, statusText, travellerName } from '@/lib/visa';
import { CHANNELS, STATUS_GROUPS, channelOf, dashboard, type DashFilter } from '@/lib/visadash';
import { getSession } from '@/lib/auth';
import { accessFor, can } from '@/lib/roles';

export const dynamic = 'force-dynamic';
const SHORT: Record<string, string> = { portal: 'B2B portal', staff: 'B2B · our team', b2c: 'B2C' };

/** All visa requests, B2B and B2C: what's new, what waits for the client or the embassy, this month, busiest destinations and clients. */
export default async function VisaDashboard({ searchParams }: { searchParams: Promise<DashFilter> }) {
  const sp = await searchParams;
  const f = sp.f || 'open';
  const d = await dashboard({ ...sp, f });
  const me = await getSession();
  const edit = !!me && can(await accessFor(me.sub, me.role), 'visas', 'edit');
  const qs = (x: Partial<DashFilter>) => '?' + new URLSearchParams(Object.entries({ ...sp, f, ...x }).filter(([, v]) => v) as [string, string][]).toString();
  const filtered = !!(sp.channel || sp.client || sp.dest || sp.from || sp.to || sp.q || sp.assigned);
  return (
    <>
      <div className="cp">
        <div className="crumbs"><h1 style={{ fontSize: 'inherit' }}>Visa requests</h1></div>
        <div className="cp-actions">
          <a className="btn" href={`/api/visas/export${qs({})}`}>Export to Excel</a>
          {edit && <Link className="btn primary" href="/visas/requests/new">New visa request</Link>}
        </div>
      </div>
      <div className="kpis">
        <Link className="kpi" href={qs({ f: 'new' })}><span>New, to accept</span><b>{d.kpi.withUs}</b><span className="muted">{d.kpi.approval} waiting for agency approval</span></Link>
        <Link className="kpi" href={qs({ f: 'review' })}><span>Under review</span><b>{d.kpi.review}</b><span className="muted">{d.kpi.info} waiting for the client’s information</span></Link>
        <Link className="kpi" href={qs({ f: 'process' })}><span>Applied, waiting for decision</span><b>{d.kpi.process}</b><span className="muted">{d.kpi.via.online} online · {d.kpi.via.embassy} at the embassy · {d.kpi.via.provider} with a provider</span></Link>
        <div className="kpi"><span>This month</span><b>{d.kpi.month} sent · {money(d.kpi.monthValue)}</b><span className="muted">{d.kpi.doneMonth} completed, {d.kpi.approvedMonth} visas approved · B2B {d.kpi.b2b} · B2C {d.kpi.b2c}</span></div>
      </div>
      <form className="sheet vfilters" method="get">
        <input type="hidden" name="f" value={f} />
        <label className="fld grow"><span>Search</span><input type="text" name="q" defaultValue={sp.q ?? ''} placeholder="Ref, traveller, passport no., client" /></label>
        <label className="fld"><span>Channel</span><select name="channel" defaultValue={sp.channel ?? ''}><option value="">All</option>{CHANNELS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        <label className="fld"><span>Client</span><select name="client" defaultValue={sp.client ?? ''}><option value="">All</option>{d.clients.map(([id, n]) => <option key={id} value={id}>{n}</option>)}</select></label>
        <label className="fld"><span>Destination</span><select name="dest" defaultValue={sp.dest ?? ''}><option value="">All</option>{d.dests.map(([id, n]) => <option key={id} value={id}>{n}</option>)}</select></label>
        <label className="fld"><span>Assigned to</span><select name="assigned" defaultValue={sp.assigned ?? ''}><option value="">Anyone</option>{me && <option value={me.sub}>Me</option>}{d.staff.filter(([id]) => id !== me?.sub).map(([id, n]) => <option key={id} value={id}>{n}</option>)}</select></label>
        <label className="fld"><span>Sent from</span><input type="date" name="from" defaultValue={sp.from ?? ''} /></label>
        <label className="fld"><span>to</span><input type="date" name="to" defaultValue={sp.to ?? ''} /></label>
        <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end' }}><button className="btn primary" type="submit">Apply</button>{filtered && <Link className="btn ghost" href={`?f=${f}`}>Clear</Link>}</div>
      </form>
      <div className="vdash">
        <section className="sheet"><h2>Busiest destinations</h2>{d.byDest.length ? <table className="mini"><tbody>{d.byDest.map((x) => <tr key={x.id}><td><Link href={qs({ dest: x.id })}>{x.name}</Link></td><td className="num">{x.n} req · {x.travellers} pax</td><td className="num">{money(x.value)}</td></tr>)}</tbody></table> : <p className="muted">Nothing sent yet.</p>}</section>
        <section className="sheet"><h2>Top clients</h2>{d.byClient.length ? <table className="mini"><tbody>{d.byClient.map((x) => <tr key={x.id}><td><Link href={qs({ client: x.id })}>{x.name}</Link></td><td className="num">{x.n} req · {x.travellers} pax</td><td className="num">{money(x.value)}</td></tr>)}</tbody></table> : <p className="muted">Nothing sent yet.</p>}</section>
      </div>
      <div className="chips" style={{ margin: '16px 0 12px' }}>{STATUS_GROUPS.filter(([k]) => !k.startsWith('via-') || d.counts[k] > 0 || f === k).map(([k, l]) => <Link key={k} className={`chip ${f === k ? 'on' : ''} ${k.startsWith('via-') ? 'sub' : ''}`} href={qs({ f: k })}>{k.startsWith('via-') ? '↳ ' : ''}{l} ({d.counts[k]})</Link>)}</div>
      {d.rows.length === 0 ? <div className="empty">No visa requests match.</div> : (
        <div className="table-wrap"><table className="vtable">
          <thead><tr><th>Request</th><th>Client</th><th>Visa</th><th>Travellers</th><th>Travel</th><th className="num">Total</th><th>Status</th></tr></thead>
          <tbody>{d.rows.map((r) => (
            <tr key={r.id}>
              <td className="nowrap"><Link href={`/visas/requests/${r.id}`}><strong>{r.ref}</strong></Link>
                <div><span className="badge" title={CHANNELS.find(([k]) => k === channelOf(r))?.[1]}>{SHORT[channelOf(r)]}</span></div>
                <div className="muted" style={{ fontSize: 12 }}>{r.submittedAt && r.status !== 'draft' ? `sent ${fmtDateTime(r.submittedAt)}` : 'not sent'}</div></td>
              <td><Link href={`/contacts/${r.contactId}`}>{r.contactName}</Link>{r.leadId && <div style={{ fontSize: 12.5 }}><Link className="muted" href={`/crm/${r.leadId}`}>{r.leadRef || 'opportunity'}</Link></div>}</td>
              <td>{r.productName} <span className="badge">{VISA_BADGE[r.productType] ?? r.productType}</span>
                <div className="muted" style={{ fontSize: 12.5 }}>{r.destName}{r.express ? ' · express' : ''} · {countryName(r.passport)} passport, living in {countryName(r.residence)}</div></td>
              <td>{r.travellers.length ? r.travellers.map((t) => <div key={t.id} style={{ fontSize: 13.5 }}>{travellerName(t)}{r.outcomes[t.id] && <span className={`badge ${r.outcomes[t.id].result === 'approved' ? 'b-green' : 'b-red'}`} style={{ marginLeft: 4 }}>{r.outcomes[t.id].result === 'approved' ? '✓' : '✗'}</span>}</div>) : <span className="muted">—</span>}</td>
              <td className="nowrap">{r.travelDate ? fmtDate(r.travelDate) : ''}{r.returnDate ? <div className="muted" style={{ fontSize: 12.5 }}>to {fmtDate(r.returnDate)}</div> : null}</td>
              <td className="num nowrap">{r.price ? money(r.price.total) : ''}</td>
              <td><span className={`badge ${VR_BADGE[r.status]}`}>{statusText(r)}</span>
                {r.assignedName && <div className="muted" style={{ fontSize: 12 }}>{r.assignedName}</div>}
                {r.status === 'process' && r.embassy.expectedDate && <div className="muted" style={{ fontSize: 12 }}>decision ~{fmtDate(r.embassy.expectedDate)}</div>}
                {r.approval?.skipped && <div className="muted" style={{ fontSize: 12 }}>approval skipped</div>}</td>
            </tr>))}
          </tbody></table></div>
      )}
      <p className="hint">Each request sent to us also appears in the CRM as an opportunity (source “Visa request”), moving to Qualified when accepted and Won or Lost when completed.</p>
    </>
  );
}
