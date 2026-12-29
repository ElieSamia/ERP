import Link from 'next/link';
import { listSuppliers } from '@/lib/bookings';
import { fmtDate, label } from '@/lib/constants';
import { CONTRACT_BADGE, CONTRACT_STATES, statusNow } from '@/lib/contracts';
import { contractViewer, listContracts, listTiers } from '@/lib/contractsdb';
import { SearchBox } from '@/components/SearchBox';

export const dynamic = 'force-dynamic';
type SP = Promise<{ q?: string; status?: string; provider?: string }>;

export default async function ContractsPage({ searchParams }: { searchParams: SP }) {
  const { q = '', status = '', provider = '' } = await searchParams;
  const [list, v, tiers, suppliers] = await Promise.all([listContracts({ q, status, providerId: provider }), contractViewer(), listTiers(), listSuppliers()]);
  const link = (o: Record<string, string>) => `/contracts?${new URLSearchParams({ ...(q ? { q } : {}), ...(status ? { status } : {}), ...(provider ? { provider } : {}), ...o })}`;
  const soon = new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10), today = new Date().toISOString().slice(0, 10);
  return (
    <>
      <div className="cp">
        <div className="crumbs"><h1 style={{ fontSize: 'inherit' }}>Contracts</h1></div>
        <div className="cp-actions">
          <Link className="btn" href="/contracts/check">Rate check</Link>
          <Link className="btn" href="/contracts/tiers">Price tiers ({tiers.length})</Link>
          <Link className="btn" href="/contracts/commissions">Commissions</Link>
          {!v.readOnly && <Link className="btn primary" href="/contracts/new">New contract</Link>}
        </div>
        <div className="cp-tools">
          <SearchBox placeholder="Search contract, provider or destination" />
          <div className="chips">{[['', 'All'], ...CONTRACT_STATES].map(([k, l]) => <Link key={k} className={`chip ${status === k ? 'on' : ''}`} href={link({ status: k })}>{l}</Link>)}</div>
          {suppliers.length > 0 && <form className="chips" action="/contracts"><select name="provider" defaultValue={provider} aria-label="Provider"><option value="">All providers</option>{suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>{status && <input type="hidden" name="status" value={status} />}<button className="btn">Filter</button></form>}
        </div>
      </div>
      {list.length === 0 ? <div className="empty">{q || status || provider ? 'No contracts match.' : 'No contracts yet. Add a provider’s or DMC’s rates once, then price bookings from them in a click. Agency agreements and price tiers are set on each agency and under Price tiers.'}</div> : (
        <div className="table-wrap"><table>
          <thead><tr><th>Contract</th><th>Provider</th><th>Destination</th><th>Travel window</th><th>Currency</th><th>Status</th></tr></thead>
          <tbody>{list.map((c) => { const st = statusNow(c); const ending = st === 'active' && c.travelTo && c.travelTo <= soon && c.travelTo >= today; return (
            <tr key={c.id}><td><Link href={`/contracts/${c.id}`}><strong>{c.ref}</strong> {c.name}</Link>{c.version > 1 && <span className="muted"> v{c.version}</span>}</td>
              <td>{c.providerName}</td><td>{c.destination}</td>
              <td>{c.travelFrom ? fmtDate(c.travelFrom) : '…'} – {c.travelTo ? fmtDate(c.travelTo) : '…'}{ending && <span className="badge b-amber" style={{ marginLeft: 6 }}>Ends within 30 days</span>}</td>
              <td>{c.currency}</td><td><span className={`badge ${CONTRACT_BADGE[st]}`}>{label(CONTRACT_STATES, st)}</span></td></tr>); })}
          </tbody></table></div>
      )}
    </>
  );
}
