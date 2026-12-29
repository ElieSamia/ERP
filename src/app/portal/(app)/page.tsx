import Link from 'next/link';
import { redirect } from 'next/navigation';
import { portalVisaList } from '@/lib/visareq';
import { getPortalCtx, getPortalSettings, supplierOrders, visibleBookings, visibleRequests, type PortalCtx } from '@/lib/portal';
import { listInvoices } from '@/lib/finance';
import { OPEN_REQ, ORDER_LABEL, docTotals, fmtDate, money, todayISO, travelDates, visaPerms } from '@/lib/constants';

export default async function PortalHome() {
  const ctx = await getPortalCtx();
  if (!ctx) redirect('/portal/login');
  if (ctx.side === 'supplier') return <SupplierHome ctx={ctx} />;
  const p = ctx.perms;
  const [s, reqs, bks, invs] = await Promise.all([getPortalSettings(), visibleRequests(ctx), visibleBookings(ctx), p.invoices === 'yes' ? listInvoices({}) : Promise.resolve([])]);
  const today = todayISO();
  const mine = invs.filter((i) => i.contactId === ctx.contactId && i.status === 'posted');
  const due = mine.reduce((sum, i) => sum + docTotals(i.lines, i.payments).balance / (i.rate || 1), 0);
  const late = mine.filter((i) => i.dueDate < today);
  const quotes = reqs.filter((r) => r.status === 'quoted' && p.acceptQuotes === 'yes');
  const approvals = reqs.filter((r) => r.status === 'approval' && p.approveQuotes === 'yes');
  const visaWaiting = visaPerms(p).approve === 'yes' ? (await portalVisaList({ userId: ctx.userId, name: ctx.name, contactId: ctx.contactId, contactName: ctx.contactName, perms: p })).filter((v) => v.status === 'approval') : [];
  const replies = reqs.filter((r) => OPEN_REQ.includes(r.status) && r.messages.at(-1)?.side === 'staff');
  const start = (b: (typeof bks)[number]) => b.departDate || b.lines.map((l) => l.date).filter(Boolean).sort()[0] || '';
  const upcoming = bks.filter((b) => b.status !== 'cancelled' && start(b) >= today).sort((a, b) => start(a).localeCompare(start(b)));
  const att = [
    ...visaWaiting.map((v) => ({ href: `/portal/visas/${v.id}`, t: `Visa approval needed: ${v.productName}`, s: `${v.ref}, prepared by ${v.createdBy}` })),
    ...approvals.map((r) => ({ href: `/portal/requests/${r.id}`, t: `Approval needed: ${r.title}`, s: `${r.ref}, accepted by ${r.approvalBy ?? 'a colleague'}` })),
    ...quotes.map((r) => ({ href: `/portal/requests/${r.id}`, t: `Quote ready: ${r.title}`, s: `${r.ref}, valid until ${fmtDate(r.quote?.validUntil)}` })),
    ...replies.map((r) => ({ href: `/portal/requests/${r.id}`, t: `New message on ${r.ref}`, s: r.title })),
    ...late.map((i) => ({ href: `/portal/invoices/${i.id}`, t: `Overdue invoice ${i.number}`, s: `${money(docTotals(i.lines, i.payments).balance)}, due ${fmtDate(i.dueDate)}` })),
  ];
  return (
    <>
      <section className="pwelcome">
        <div><h1>Welcome, {ctx.name.split(' ')[0]}</h1><p>{ctx.contactName}. {s.welcome}</p></div>
        <div className="cp-actions">{p.requests === 'create' && <Link className="btn primary" href="/portal/requests/new">New request</Link>}</div>
      </section>
      <div className="kpis">
        {p.requests !== 'none' && <div className="kpi"><span>Open requests</span><b>{reqs.filter((r) => OPEN_REQ.includes(r.status)).length}</b></div>}
        {p.bookings !== 'none' && <div className="kpi"><span>Upcoming trips</span><b>{upcoming.length}</b></div>}
        {p.invoices === 'yes' && <div className="kpi"><span>Balance due</span><b>{money(due)}</b>{late.length > 0 && <span className="late-t">{late.length} overdue</span>}</div>}
      </div>
      <div className="rgrid">
        <section className="sheet"><h2>Needs your attention</h2>
          {att.length ? <ul className="agenda">{att.map((a) => <li key={a.href + a.t}><Link className="ag" href={a.href}><i className="dot k-due" aria-hidden="true" /><span className="ag-time" /><span><b>{a.t}</b><span className="muted ag-sub">{a.s}</span></span></Link></li>)}</ul>
            : <p className="muted" style={{ margin: 0 }}>Nothing right now.</p>}
        </section>
        {(p.invoices === 'yes' || p.statement === 'yes') && await (async () => {
          const t = await (await import('@/lib/contractsdb')).portalTerms(ctx.contactId);
          const cm = await (await import('@/lib/commissions')).portalCommissions(ctx.contactId);
          if (!t.hasAgreement && !t.creditLimit && !cm.pending && !cm.earned && !cm.paid) return null;
          return <section className="sheet"><h2>Your terms with us</h2><ul className="plain">
            {t.tier && <li>Price level: <b>{t.tier}</b></li>}
            {t.paymentDays != null && <li>Payment: <b>{t.paymentDays} days</b> after the invoice</li>}
            {t.depositPct != null && t.depositPct > 0 && <li>Deposit at confirmation: <b>{t.depositPct}%</b></li>}
            {t.creditLimit > 0 && <li>Credit limit: <b>{money(t.creditLimit)}</b></li>}
            {t.validTo && <li>Agreement valid until {fmtDate(t.validTo)}</li>}
            {(cm.pending > 0 || cm.earned > 0 || cm.paid > 0) && <li>Your commissions: <b>{money(cm.earned)}</b> earned and due to you{cm.pending > 0 ? <>, {money(cm.pending)} once your invoices are paid</> : null}{cm.paid > 0 ? <>; {money(cm.paid)} paid so far</> : null}. Paid monthly.</li>}
          </ul></section>;
        })()}
        {p.bookings !== 'none' && <section className="sheet"><h2>Upcoming trips</h2>
          {upcoming.length ? <ul className="agenda">{upcoming.slice(0, 6).map((b) => <li key={b.id}><Link className="ag" href={`/portal/bookings/${b.id}`}><i className="dot k-flight" aria-hidden="true" /><span className="ag-time" /><span><b>{b.destinationName || b.ref}, {travelDates(b)}</b><span className="muted ag-sub">{b.ref}</span></span></Link></li>)}</ul>
            : <p className="muted" style={{ margin: 0 }}>No upcoming trips.</p>}
        </section>}
      </div>
    </>
  );
}

/** A supplier's dashboard: orders to confirm, bills to send, and what we still owe them. */
async function SupplierHome({ ctx }: { ctx: PortalCtx }) {
  const p = ctx.perms;
  const orders = await supplierOrders(ctx);
  const toConfirm = orders.filter((o) => o.status === 'confirmed' && !o.supplierAck);
  const toBill = orders.filter((o) => o.status === 'confirmed' && o.supplierAck && !o.supplierBill);
  const owed = orders.filter((o) => o.status === 'billed').reduce((s, o) => s + docTotals(o.lines, o.payments).balance, 0);
  const recent = orders.flatMap((o) => o.payments.map((x) => ({ ...x, poRef: o.ref }))).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 5);
  const att = [
    ...(p.orders === 'respond' ? toConfirm.map((o) => ({ href: `/portal/orders/${o.id}`, t: `Please confirm ${o.ref}`, s: `Ordered ${fmtDate(o.orderDate)}, ${money(docTotals(o.lines).total)}` })) : []),
    ...(p.bills === 'upload' ? toBill.map((o) => ({ href: `/portal/orders/${o.id}`, t: `Send your bill for ${o.ref}`, s: `Confirmed${o.supplierAck?.ref ? `, your reference ${o.supplierAck.ref}` : ''}` })) : []),
    ...orders.filter((o) => o.thread.at(-1)?.side === 'staff').map((o) => ({ href: `/portal/orders/${o.id}`, t: `New message on ${o.ref}`, s: ORDER_LABEL(o)[0] })),
  ];
  return (
    <>
      <section className="pwelcome"><div><h1>Welcome, {ctx.name.split(' ')[0]}</h1><p>{ctx.contactName}. Your purchase orders, bills and payments with us.</p></div></section>
      <div className="kpis">
        {p.orders !== 'none' && <div className="kpi"><span>To confirm</span><b>{toConfirm.length}</b></div>}
        {p.bills === 'upload' && <div className="kpi"><span>Waiting for your bill</span><b>{toBill.length}</b></div>}
        {p.payments === 'yes' && <div className="kpi"><span>Billed, not yet paid</span><b>{money(owed)}</b></div>}
      </div>
      <div className="rgrid">
        <section className="sheet"><h2>Needs your attention</h2>
          {att.length ? <ul className="agenda">{att.map((a) => <li key={a.href + a.t}><Link className="ag" href={a.href}><i className="dot k-due" aria-hidden="true" /><span className="ag-time" /><span><b>{a.t}</b><span className="muted ag-sub">{a.s}</span></span></Link></li>)}</ul>
            : <p className="muted" style={{ margin: 0 }}>Nothing right now.</p>}
        </section>
        {p.payments === 'yes' && <section className="sheet"><h2>Recent payments</h2>
          {recent.length ? <ul className="agenda">{recent.map((x) => <li key={x.id}><Link className="ag" href="/portal/payments"><i className="dot k-pay" aria-hidden="true" /><span className="ag-time" /><span><b>{money(x.amount)}, {fmtDate(x.date)}</b><span className="muted ag-sub">{x.ref} for {x.poRef}</span></span></Link></li>)}</ul>
            : <p className="muted" style={{ margin: 0 }}>No payments yet.</p>}
        </section>}
      </div>
    </>
  );
}
