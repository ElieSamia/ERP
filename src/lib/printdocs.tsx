import { db } from './db';
import { FlightItinerary } from './itinerary';
import type { ReactNode } from 'react';
import { ObjectId } from 'mongodb';
import { getBooking } from './bookings';
import { getFinance, getInvoice, getPurchase, listInvoices, listPurchases } from './finance';
import { getCompany, getContact } from './queries';
import {
  AGE, PAY_METHODS, SERVICE_TYPES, type DocKind, ageBucket, docTotals, fmtDate, fmtRange, label, money, nights, r2, sell, totals, travList, travelDates,
} from './constants';
import { PaperHead, PaperFoot, paperStyle } from './paper';
import { layoutFor } from './branding';
import type { Contact } from './types';

/** Every printable document, used by the staff print pages and by public share links. */
export type { DocKind };
export const DOC_KIND_NAMES: Record<DocKind, string> = {
  confirm: 'booking confirmation', vouchers: 'hotel vouchers', invoice: 'invoice', receipt: 'payment receipt', po: 'purchase order', voucher: 'payment voucher', statement: 'statement of account', supstatement: 'supplier statement', credit: 'credit note', refund: 'refund voucher', recon: 'reconciliation statement',
};
export type LoadedDoc = {
  title: string; number: string; party: Contact | null; model: 'booking' | 'invoice' | 'purchase' | 'contact'; recordId: string;
  back: string; backLabel: string; node: ReactNode;
};

export async function loadDoc(kind: DocKind, id: string, pid?: string, opts: { prices?: boolean } = {}): Promise<LoadedDoc | null> {
  if (!ObjectId.isValid(id)) return null;
  const [company, L] = await Promise.all([getCompany(), layoutFor(kind)]);

  if (kind === 'supstatement') {
    const contact = await getContact(id);
    if (!contact) return null;
    const pos = (await listPurchases({})).filter((p) => p.supplierId === id && (p.status === 'billed' || p.status === 'paid'));
    type Row = { date: string; ref: string; text: string; billed: number; paid: number };
    const rows: Row[] = [];
    for (const p of pos) {
      rows.push({ date: p.billDate || p.orderDate, ref: p.billRef || p.ref, text: `Bill for ${p.ref}${p.bookingRef ? `, booking ${p.bookingRef}` : ''}`, billed: docTotals(p.lines).total, paid: 0 });
      for (const x of p.payments) if (!x.cancelled && x.method !== 'credit') rows.push({ date: x.date, ref: x.ref, text: x.method === 'recon' ? `Settled against our invoices (${p.billRef || p.ref})` : `Payment for ${p.ref}`, billed: 0, paid: x.amount });
    }
    const { listCredits } = await import('./credits');
    for (const c of await listCredits({ partnerId: id, side: 'supplier' })) {
      rows.push({ date: c.date, ref: c.theirRef || c.number, text: `Credit note for ${c.docRef}`, billed: 0, paid: c.total });
      for (const r of c.refunds) if (!r.cancelled) rows.push({ date: r.date, ref: r.ref, text: `Refund received on ${c.number}`, billed: r.amount, paid: 0 });
    }
    rows.sort((a, b) => a.date.localeCompare(b.date) || a.ref.localeCompare(b.ref));
    let run = 0;
    const number = `As of ${fmtDate(new Date().toISOString().slice(0, 10))}`;
    return {
      title: 'Supplier statement', number, party: contact, model: 'contact', recordId: id, back: `/contacts/${id}`, backLabel: 'Back to the contact',
      node: (
        <article className="paper" style={paperStyle(L)}>
          <PaperHead company={company} layout={L} title="Supplier statement" number={number} party={contact} partyLabel="Supplier" showTax meta={[['Currency', 'USD']]} />
          <table>
            <thead><tr><th>Date</th><th>Reference</th><th>Description</th><th className="r">Billed</th><th className="r">Paid</th><th className="r">Still owed</th></tr></thead>
            <tbody>{rows.length ? rows.map((x, i) => { run = r2(run + x.billed - x.paid); return <tr key={i}><td>{fmtDate(x.date)}</td><td>{x.ref}</td><td>{x.text}</td><td className="r">{x.billed ? money(x.billed) : ''}</td><td className="r">{x.paid ? money(x.paid) : ''}</td><td className="r">{money(run)}</td></tr>; }) : <tr><td colSpan={6}>No bills recorded yet.</td></tr>}</tbody>
          </table>
          <div className="tot"><div className="g"><span>Still owed to you</span><span>{money(run)}</span></div></div>
          <PaperFoot company={company} layout={L} note="Bills appear here once we have recorded them. Please contact us if anything is missing." />
        </article>
      ),
    };
  }

  if (kind === 'statement') {
    // An agency that also sells to us: the statement shows what we owe it too, and the net.
    const sc = await (await db()).collection('contacts').findOne({ _id: new ObjectId(id) }, { projection: { type: 1, alsoSupplier: 1 } }).catch(() => null);
    const both = sc?.type === 'agency' && sc.alsoSupplier === true ? await (await import('./recon')).bothSides(id) : null;
    const contact = await getContact(id);
    if (!contact) return null;
    const invs = (await listInvoices({})).filter((i) => i.contactId === id && i.status !== 'draft');
    type Row = { date: string; ref: string; text: string; charge: number; paid: number };
    const rows: Row[] = [];
    for (const i of invs) {
      // The statement is in USD: other-currency invoices are converted at their own rate, with the original amount noted.
      const u = (n: number) => r2(n / (i.rate || 1)), cur = i.currency !== 'USD' ? ` (${money(docTotals(i.lines).total, i.currency)})` : '';
      rows.push({ date: i.date, ref: i.number ?? '', text: `Invoice, due ${fmtDate(i.dueDate)}${cur}`, charge: u(docTotals(i.lines).total), paid: 0 });
      for (const p of i.payments) if (!p.cancelled && p.method !== 'credit') rows.push({ date: p.date, ref: p.ref, text: p.method === 'recon' ? `Settled against your bills (${i.number})` : `Payment for ${i.number}`, charge: 0, paid: u(p.amount) });
    }
    const { listCredits } = await import('./credits');
    for (const c of await listCredits({ partnerId: id, side: 'customer' })) {
      rows.push({ date: c.date, ref: c.number, text: `Credit note for ${c.docRef}`, charge: 0, paid: r2(c.total / c.rate) });
      for (const r of c.refunds) if (!r.cancelled) rows.push({ date: r.date, ref: r.ref, text: `Refund paid on ${c.number}`, charge: r2(r.amount / c.rate), paid: 0 });
    }
    rows.sort((a, b) => a.date.localeCompare(b.date) || a.ref.localeCompare(b.ref));
    let run = 0;
    const today = new Date().toISOString().slice(0, 10);
    const ages: Record<string, number> = {};
    for (const [k] of AGE) ages[k] = 0;
    for (const i of invs.filter((x) => x.status === 'posted')) { const k = ageBucket(i.dueDate, today); ages[k] = r2(ages[k] + docTotals(i.lines, i.payments).balance / (i.rate || 1)); }
    const number = `As of ${fmtDate(today)}`;
    return {
      title: 'Statement of account', number, party: contact, model: 'contact', recordId: id, back: `/contacts/${id}`, backLabel: 'Back to the contact',
      node: (
        <article className="paper" style={paperStyle(L)}>
          <PaperHead company={company} layout={L} title="Statement of account" number={number} party={contact} partyLabel="Customer" showTax meta={[['Currency', 'USD']]} />
          <table>
            <thead><tr><th>Date</th><th>Reference</th><th>Description</th><th className="r">Invoices</th><th className="r">Payments</th><th className="r">Balance</th></tr></thead>
            <tbody>{rows.length ? rows.map((x, i) => { run = r2(run + x.charge - x.paid); return <tr key={i}><td>{fmtDate(x.date)}</td><td>{x.ref}</td><td>{x.text}</td><td className="r">{x.charge ? money(x.charge) : ''}</td><td className="r">{x.paid ? money(x.paid) : ''}</td><td className="r">{money(run)}</td></tr>; }) : <tr><td colSpan={6}>No invoices yet.</td></tr>}</tbody>
          </table>
          <div className="tot"><div className="g"><span>Balance due</span><span>{money(run)}</span></div>
            {both && <><div><span>We owe you (open bills)</span><span>{money(both.weOwe)}</span></div><div className="g"><span>{both.net >= 0 ? 'Net: you owe us' : 'Net: we owe you'}</span><span>{money(Math.abs(r2(run - both.weOwe)))}</span></div></>}</div>
          <h3>Ageing of open invoices</h3>
          <table><thead><tr>{AGE.map(([, l]) => <th key={l} className="r">{l}</th>)}</tr></thead><tbody><tr>{AGE.map(([k]) => <td key={k} className="r">{money(ages[k])}</td>)}</tr></tbody></table>
          <PaperFoot company={company} layout={L} note="Please contact us if anything on this statement looks wrong." />
        </article>
      ),
    };
  }

  if (kind === 'confirm' || kind === 'vouchers') {
    const b = await getBooking(id);
    if (!b) return null;
    const contact = await getContact(b.contactId);
    const stamp = b.status === 'draft' ? 'Draft, not confirmed' : b.status === 'cancelled' ? 'Cancelled' : undefined;
    const trav = travList(b.travellers);
    const travNode = <p>{trav.length ? trav.map((t) => <span key={t}>{t}<br /></span>) : 'To be confirmed'}</p>;
    const base = { party: contact, model: 'booking' as const, recordId: b.id, back: `/bookings/${b.id}`, backLabel: 'Back to the booking' };
    if (kind === 'confirm') {
      const prices = !!opts.prices;
      // Flight details live on the server-side copy of each service (the Rates offer); the itinerary never shows prices.
      const raw = ObjectId.isValid(b.id) ? await (await db()).collection('bookings').findOne({ _id: new ObjectId(b.id) }, { projection: { lines: 1 } }) : null;
      const meta: [string, string][] = [['Booking date', fmtDate(b.bookingDate)], ['Travel dates', travelDates(b)]];
      if (b.tripType !== 'service') meta.push(['Route', `${b.origin} to ${b.destination}${b.tripType === 'oneway' ? ', one way' : ''}`]);
      if (b.destinationName) meta.push(['Destination', b.destinationName]);
      return {
        ...base, title: 'Booking confirmation', number: b.ref,
        node: (
          <article className="paper" style={paperStyle(L)}>
            <PaperHead company={company} layout={L} title="Booking confirmation" number={b.ref} party={contact} partyLabel="Customer" meta={meta} stamp={stamp} />
            <h3>Travellers</h3>{travNode}
            <table>
              <thead><tr><th>Service</th><th>Details</th><th>Dates</th>{prices && <th className="r">Price</th>}</tr></thead>
              <tbody>{b.lines.map((l) => <tr key={l.id}><td>{label(SERVICE_TYPES, l.type)}</td><td>{l.desc}</td><td>{fmtRange(l.date, l.dateTo)}</td>{prices && <td className="r">{money(sell(l))}</td>}</tr>)}</tbody>
            </table>
            {prices && <div className="tot"><div className="g"><span>Total</span><span>{money(totals(b.lines).total)}</span></div></div>}
            {raw && <FlightItinerary lines={((raw.lines ?? []) as { id: string; type: string }[])} />}
            {b.tripNotes && <><h3>Important information</h3><p className="pre">{b.tripNotes}</p></>}
            <PaperFoot company={company} layout={L} note="Please check names and dates against passports and tell us about any difference right away." />
          </article>
        ),
      };
    }
    const hotels = b.lines.filter((l) => l.type === 'hotel' || l.type === 'package');
    const providers = await Promise.all(hotels.map((l) => (ObjectId.isValid(l.supplierId) ? getContact(l.supplierId) : Promise.resolve(null))));
    return {
      ...base, title: 'Hotel vouchers', number: b.ref,
      node: (
        <article className="paper" style={paperStyle(L)}>
          {hotels.length === 0 && <p>This booking has no hotel or package services, so there is no voucher to print.</p>}
          {hotels.map((l, i) => (
            <section key={l.id} className="vpage">
              <PaperHead company={company} layout={L} title="Hotel voucher" number={`${b.ref}/${i + 1}`} party={providers[i]} partyLabel="Service provider" stamp={stamp}
                meta={[['Booking', b.ref], ['Check-in', l.date ? fmtDate(l.date) : 'To be confirmed'], ['Check-out', l.dateTo ? fmtDate(l.dateTo) : 'To be confirmed'], ['Nights', String(nights(l.date, l.dateTo) || '')]]} />
              <h3>Guests</h3>{travNode}
              <h3>Accommodation and services</h3><p className="pre">{l.desc}</p>
              <p className="small">Booked for {b.contactName}.</p>
              <PaperFoot company={company} layout={L} note="Please present this voucher at check-in. Extras not listed are payable directly to the hotel." sigs={['Issued by', 'Hotel stamp']} />
            </section>
          ))}
        </article>
      ),
    };
  }

  if (kind === 'recon') {
    const { getRecon } = await import('./recon');
    const r = await getRecon(id);
    if (!r) return null;
    const contact = await getContact(r.partnerId);
    return {
      party: contact, model: 'contact' as never, recordId: r.partnerId, back: `/contacts/${r.partnerId}`, backLabel: 'Back to the agency', title: 'Reconciliation statement', number: r.number,
      node: (
        <article className="paper" style={paperStyle(L)}>
          <PaperHead company={company} layout={L} title="Reconciliation statement" number={r.number} party={contact} partyLabel="With" showTax stamp={r.cancelled ? 'Cancelled' : undefined}
            meta={[['Date', fmtDate(r.date)], ['Amount reconciled', money(r.amount)]]} />
          <h3>Your invoices from us, settled</h3>
          <table><thead><tr><th>Invoice</th><th className="r">Amount settled</th></tr></thead>
            <tbody>{r.invoices.map((x) => <tr key={x.docId}><td>{x.ref}</td><td className="r">{money(x.amount)}{x.currency && x.amountCur !== undefined ? ` (${money(x.amountCur, x.currency)})` : ''}</td></tr>)}</tbody></table>
          <h3>Your bills to us, settled</h3>
          <table><thead><tr><th>Bill</th><th className="r">Amount settled</th></tr></thead>
            <tbody>{r.bills.map((x) => <tr key={x.docId}><td>{x.ref}</td><td className="r">{money(x.amount)}</td></tr>)}</tbody></table>
          <div className="tot"><div className="g"><span>Settled against each other</span><span>{money(r.amount)}</span></div></div>
          {r.notes && <p><b>Notes:</b> {r.notes}</p>}
          {r.cancelled && <p><b>Cancelled</b> {fmtDate(r.cancelled.at)}: {r.cancelled.reason}</p>}
          <PaperFoot company={company} layout={L} />
        </article>
      ),
    };
  }
  if (kind === 'credit' || kind === 'refund') {
    const { getCredit } = await import('./credits');
    const c = await getCredit(id);
    if (!c) return null;
    const contact = await getContact(c.partnerId);
    const cust = c.side === 'customer';
    const base = { party: contact, model: (cust ? 'invoice' : 'purchase') as 'invoice' | 'purchase', recordId: c.docId, back: cust ? `/invoicing/${c.docId}` : `/purchasing/${c.docId}`, backLabel: cust ? 'Back to the invoice' : 'Back to the order' };
    const m = (n: number) => money(n, c.currency);
    if (kind === 'credit') {
      const t = docTotals(c.lines);
      return {
        ...base, title: cust ? 'Credit note' : 'Supplier credit note', number: c.number,
        node: (
          <article className="paper" style={paperStyle(L)}>
            <PaperHead company={company} layout={L} title={cust ? 'Credit note' : 'Supplier credit note'} number={c.number} party={contact} partyLabel={cust ? 'Credited to' : 'From supplier'} showTax
              meta={[['Date', fmtDate(c.date)], [cust ? 'For invoice' : 'For bill', c.docRef], ...(c.theirRef ? [['Their reference', c.theirRef] as [string, string]] : []), ['Currency', c.currency]]} />
            <p><b>Reason:</b> {c.reason}</p>
            <table>
              <thead><tr><th>Description</th><th>VAT</th><th className="r">Amount</th><th className="r">VAT amount</th></tr></thead>
              <tbody>{c.lines.map((l) => <tr key={l.id}><td>{l.desc}</td><td>{l.vat}%</td><td className="r">{m(l.amount)}</td><td className="r">{m(r2(l.amount * l.vat / 100))}</td></tr>)}</tbody>
            </table>
            <div className="tot">
              <div><span>Untaxed amount</span><span>{m(t.untaxed)}</span></div>
              <div><span>VAT</span><span>{m(t.vat)}</span></div>
              <div className="g"><span>Total credited</span><span>{m(t.total)}</span></div>
              {c.allocations.map((a, i) => <div key={i}><span>Applied to {a.ref}</span><span>{m(a.amount)}</span></div>)}
              {c.refunded > 0 && <div><span>Refunded</span><span>{m(c.refunded)}</span></div>}
              {c.available > 0.004 && <div><span><b>Credit remaining</b></span><span><b>{m(c.available)}</b></span></div>}
            </div>
            {c.currency !== 'USD' && <p className="muted">USD equivalent at {c.rate} {c.currency} per USD: {money(r2(t.total / c.rate))}.</p>}
            <PaperFoot company={company} layout={L} />
          </article>
        ),
      };
    }
    const r = c.refunds.find((x) => x.id === pid);
    if (!r) return null;
    const fin = await getFinance();
    return {
      ...base, title: cust ? 'Refund voucher' : 'Refund received', number: r.ref,
      node: (
        <article className="paper" style={paperStyle(L)}>
          <PaperHead company={company} layout={L} title={cust ? 'Refund voucher' : 'Refund received'} number={r.ref} party={contact} partyLabel={cust ? 'Paid to' : 'Received from'} showTax stamp={r.cancelled ? 'Cancelled' : undefined}
            meta={[['Date', fmtDate(r.date)], ['Method', label(PAY_METHODS, r.method)], [cust ? 'Paid from' : 'Received into', fin.accounts.find((a) => a.id === r.accountId)?.name ?? '']]} />
          <div className="amountbox"><span className="lbl">{cust ? 'Amount refunded' : 'Amount received back'}</span><div className="big">{m(r.amount)}</div></div>
          <table><tbody>
            <tr><td>Credit note</td><td className="r">{c.number}</td></tr>
            <tr><td>{cust ? 'Original invoice' : 'Original bill'}</td><td className="r">{c.docRef}</td></tr>
            <tr><td>Reason</td><td className="r">{c.reason}</td></tr>
            {r.cancelled && <tr><td>Cancelled</td><td className="r">{fmtDate(r.cancelled.at)}: {r.cancelled.reason}</td></tr>}
          </tbody></table>
          <PaperFoot company={company} layout={L} />
        </article>
      ),
    };
  }

  if (kind === 'invoice' || kind === 'receipt') {
    const inv = await getInvoice(id);
    if (!inv) return null;
    const contact = await getContact(inv.contactId);
    const base = { party: contact, model: 'invoice' as const, recordId: inv.id, back: `/invoicing/${inv.id}`, backLabel: 'Back to the invoice' };
    const m = (n: number) => money(n, inv.currency);
    if (kind === 'invoice') {
      const t = docTotals(inv.lines, inv.payments);
      const stamp = inv.status === 'draft' ? 'Draft' : inv.status === 'paid' ? 'Paid' : undefined;
      return {
        ...base, title: 'Invoice', number: inv.number ?? 'Draft',
        node: (
          <article className="paper" style={paperStyle(L)}>
            <PaperHead company={company} layout={L} title="Invoice" number={inv.number ?? 'Draft'} party={contact} partyLabel="Bill to" showTax stamp={stamp}
              meta={[['Invoice date', fmtDate(inv.date)], ['Due date', fmtDate(inv.dueDate)], ['Booking', inv.bookingRef ?? ''], ...(inv.currency !== 'USD' ? [['Currency', inv.currency] as [string, string]] : [])]} />
            <table>
              <thead><tr><th>Description</th><th>VAT</th><th className="r">Amount</th><th className="r">VAT amount</th></tr></thead>
              <tbody>{inv.lines.map((l) => <tr key={l.id}><td>{l.desc}</td><td>{l.vat}%</td><td className="r">{m(l.amount)}</td><td className="r">{m(r2(l.amount * l.vat / 100))}</td></tr>)}</tbody>
            </table>
            <div className="tot">
              <div><span>Untaxed amount</span><span>{m(t.untaxed)}</span></div>
              <div><span>VAT</span><span>{m(t.vat)}</span></div>
              <div className="g"><span>Total</span><span>{m(t.total)}</span></div>
              {t.credited > 0 && <div><span>Credit notes applied</span><span>{m(t.credited)}</span></div>}
              {t.paid > 0 && <div><span>Paid</span><span>{m(t.paid)}</span></div>}
              {(t.paid > 0 || t.credited > 0) && <div><span><b>Balance due</b></span><span><b>{m(t.balance)}</b></span></div>}
            </div>
            {inv.currency !== 'USD' && <p className="muted">Exchange rate {inv.rate.toLocaleString('en-US')} {inv.currency} per USD. Total in USD: {money(r2(t.total / inv.rate))}{inv.currency === 'LBP' ? '' : ''}.</p>}
            {inv.notes && <p className="pre">{inv.notes}</p>}
            <PaperFoot company={company} layout={L} note="Thank you for travelling with us." />
          </article>
        ),
      };
    }
    const idx = inv.payments.findIndex((p) => p.id === pid);
    if (idx < 0) return null;
    const p = inv.payments[idx];
    const fin = await getFinance();
    return {
      ...base, title: 'Payment receipt', number: p.ref,
      node: (
        <article className="paper" style={paperStyle(L)}>
          <PaperHead company={company} layout={L} title="Payment receipt" number={p.ref} party={contact} partyLabel="Received from" showTax stamp={p.cancelled ? 'Cancelled' : undefined}
            meta={[['Date', fmtDate(p.date)], ['Method', label(PAY_METHODS, p.method)], ['Received into', fin.accounts.find((a) => a.id === p.accountId)?.name ?? '']]} />
          <div className="amountbox"><span className="lbl">Amount received</span><div className="big">{m(p.amount)}</div></div>
          <table><tbody>
            <tr><td>For invoice</td><td className="r">{inv.number}</td></tr>
            <tr><td>Invoice total</td><td className="r">{m(docTotals(inv.lines).total)}</td></tr>
            {p.cancelled ? <tr><td>Cancelled</td><td className="r">{fmtDate(p.cancelled.at)}: {p.cancelled.reason}</td></tr>
              : <tr><td>Balance after this payment</td><td className="r"><b>{m(docTotals(inv.lines, inv.payments.slice(0, idx + 1)).balance)}</b></td></tr>}
          </tbody></table>
          <PaperFoot company={company} layout={L} note="Thank you for your payment." sigs={['Received by', 'Customer']} />
        </article>
      ),
    };
  }

  const po = await getPurchase(id);
  if (!po) return null;
  const supplier = await getContact(po.supplierId);
  const base = { party: supplier, model: 'purchase' as const, recordId: po.id, back: `/purchasing/${po.id}`, backLabel: 'Back to the order' };
  if (kind === 'po') {
    const booking = po.bookingId ? await getBooking(po.bookingId) : null;
    const t = docTotals(po.lines);
    const stamp = po.status === 'draft' ? 'Request for quotation' : po.status === 'cancelled' ? 'Cancelled' : undefined;
    const trav = booking ? travList(booking.travellers) : [];
    return {
      ...base, title: 'Purchase order', number: po.ref,
      node: (
        <article className="paper" style={paperStyle(L)}>
          <PaperHead company={company} layout={L} title="Purchase order" number={po.ref} party={supplier} partyLabel="Supplier" showTax stamp={stamp}
            meta={[['Order date', fmtDate(po.orderDate)], ['Our reference', booking?.ref ?? ''], ['Travel dates', booking ? travelDates(booking) : '']]} />
          {trav.length > 0 && <><h3>Travellers</h3><p>{trav.map((x) => <span key={x}>{x}<br /></span>)}</p></>}
          <table>
            <thead><tr><th>Service</th><th>Description</th><th>VAT</th><th className="r">Amount</th></tr></thead>
            <tbody>{po.lines.map((l) => <tr key={l.id}><td>{label(SERVICE_TYPES, l.type)}</td><td>{l.desc}</td><td>{l.vat}%</td><td className="r">{money(l.amount)}</td></tr>)}</tbody>
          </table>
          <div className="tot"><div><span>Untaxed amount</span><span>{money(t.untaxed)}</span></div><div><span>VAT</span><span>{money(t.vat)}</span></div><div className="g"><span>Total</span><span>{money(t.total)}</span></div></div>
          {po.notes && <p className="pre">{po.notes}</p>}
          <PaperFoot company={company} layout={L} note="Please quote the purchase order number on your invoice." sigs={['Authorised by', 'Accepted by supplier']} />
        </article>
      ),
    };
  }
  const idx = po.payments.findIndex((p) => p.id === pid);
  if (idx < 0) return null;
  const x = po.payments[idx];
  const fin = await getFinance();
  return {
    ...base, title: 'Payment voucher', number: x.ref,
    node: (
      <article className="paper" style={paperStyle(L)}>
        <PaperHead company={company} layout={L} title="Payment voucher" number={x.ref} party={supplier} partyLabel="Paid to" stamp={x.cancelled ? 'Cancelled' : undefined}
          meta={[['Date', fmtDate(x.date)], ['Method', label(PAY_METHODS, x.method)], ['Paid from', fin.accounts.find((a) => a.id === x.accountId)?.name ?? ''], ['Supplier bill', po.billRef]]} />
        <div className="amountbox"><span className="lbl">Amount paid</span><div className="big">{money(x.amount)}</div></div>
        <table><tbody>
          <tr><td>For purchase order</td><td className="r">{po.ref}</td></tr>
          <tr><td>Bill total</td><td className="r">{money(docTotals(po.lines).total)}</td></tr>
          <tr><td>Still owed after this payment</td><td className="r"><b>{money(docTotals(po.lines, po.payments.slice(0, idx + 1)).balance)}</b></td></tr>
        </tbody></table>
        <PaperFoot company={company} layout={L} sigs={['Prepared by', 'Received by supplier']} />
      </article>
    ),
  };
}
