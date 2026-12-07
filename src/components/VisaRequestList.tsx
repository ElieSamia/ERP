import Link from 'next/link';
import { countryName } from '@/lib/countries';
import { fmtDateTime, money } from '@/lib/constants';
import { VR_BADGE, VR_STATES, type VisaRequest } from '@/lib/visa';

/** Visa requests as a table, for the ERP and the portal. */
export function VisaRequestList({ rows, href, showAgency, filters, active, empty }: { rows: VisaRequest[]; href: string; showAgency: boolean; filters: [string, string, number][]; active: string; empty: string }) {
  return (
    <>
      <div className="chips" style={{ marginBottom: 12 }}>{filters.map(([k, l, n]) => <Link key={k} className={`chip ${active === k ? 'on' : ''}`} href={`?f=${k}`}>{l} ({n})</Link>)}</div>
      {rows.length === 0 ? <div className="empty">{empty}</div> : (
        <div className="table-wrap"><table>
          <thead><tr><th>Request</th>{showAgency && <th>Agency</th>}<th>Visa</th><th>Passport · residence</th><th className="num">Travellers</th><th>Travel</th><th className="num">Total</th><th>Status</th><th>Last update</th></tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.id}><td><Link href={`${href}/${r.id}`}><strong>{r.ref}</strong></Link>{r.source === 'staff' && <div className="muted" style={{ fontSize: 12.5 }}>by our office</div>}</td>
              {showAgency && <td>{r.contactName}</td>}
              <td>{r.productName}<div className="muted" style={{ fontSize: 12.5 }}>{r.destName}</div></td>
              <td>{countryName(r.passport)} · {countryName(r.residence)}</td><td className="num">{r.travellers.length}</td><td>{r.travelDate}</td>
              <td className="num">{r.price ? money(r.price.total) : ''}</td>
              <td><span className={`badge ${VR_BADGE[r.status]}`}>{VR_STATES.find(([k]) => k === r.status)?.[1]}</span></td>
              <td>{fmtDateTime(r.messages.at(-1)?.at ?? r.createdAt)}</td></tr>))}
          </tbody></table></div>
      )}
    </>
  );
}
