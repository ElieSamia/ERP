'use client';
import { useEffect, useState } from 'react';

/** The list of Settings sections down the left: click to jump, and the one on screen is highlighted. */
export function SettingsNav({ items }: { items: [string, string][] }) {
  const [cur, setCur] = useState(items[0]?.[0] ?? '');
  useEffect(() => {
    const els = items.map(([id]) => document.getElementById(`s-${id}`)).filter((e): e is HTMLElement => !!e);
    const io = new IntersectionObserver((entries) => {
      const vis = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
      if (vis[0]) setCur(vis[0].target.id.slice(2));
    }, { rootMargin: '-90px 0px -60% 0px' });
    els.forEach((e) => io.observe(e));
    if (location.hash.startsWith('#s-')) setCur(location.hash.slice(3));
    return () => io.disconnect();
  }, [items]);
  return (
    <nav className="setnav" aria-label="Settings sections">
      <ul>{items.map(([id, l]) => (
        <li key={id}><a href={`#s-${id}`} aria-current={cur === id ? 'true' : undefined} className={cur === id ? 'on' : ''}
          onClick={() => setCur(id)}>{l}</a></li>))}
      </ul>
    </nav>
  );
}
