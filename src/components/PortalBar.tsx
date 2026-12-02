'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

export function PortalBar({ company, account, user, links, logo = false, sides, side }: { company: string; account: string; user: string; links: [string, string][]; logo?: boolean; sides?: ('customer' | 'supplier')[]; side?: 'customer' | 'supplier' }) {
  const path = usePathname();
  async function switchTo(s: 'customer' | 'supplier') {
    await fetch('/api/portal/side', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ side: s }) }).catch(() => null);
    location.href = '/portal';
  }
  async function signOut() {
    await fetch('/api/portal/auth/logout', { method: 'POST' }).catch(() => null);
    window.location.href = '/portal/login';
  }
  return (
    <header className="topbar">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {logo && <img src="/logo" alt="" className="bar-logo" />}
      <span className="brand">{company}</span>
      <nav className="modnav" aria-label="Portal">
        {links.map(([href, l]) => { const on = href === '/portal' ? path === '/portal' : path.startsWith(href); return <Link key={href} href={href} className={on ? 'on' : ''} aria-current={on ? 'page' : undefined}>{l}</Link>; })}
      </nav>
      {sides && <span className="sideswitch" role="group" aria-label="Buying or selling">{sides.map((s) => <button key={s} className={s === side ? 'on' : ''} aria-pressed={s === side} onClick={() => s !== side && switchTo(s)}>{s === 'customer' ? 'Buying' : 'Selling'}</button>)}</span>}
      <span className="who">{user}, {account}</span>
      <button className="signout" onClick={signOut}>Sign out</button>
    </header>
  );
}
