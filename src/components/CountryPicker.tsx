'use client';
import { useMemo, useRef, useState } from 'react';
import { COUNTRIES, countryName } from '@/lib/countries';
import type { Group } from '@/lib/visa';

/** Countries (and, optionally, country groups) picked by typing: chips for what's chosen, a short list to add from. */
export function CountryPicker({ id, label, countries, groups = [], allGroups = [], onChange, withGroups = true, disabled, placeholder = 'Type a country or group' }: {
  id: string; label: string; countries: string[]; groups?: string[]; allGroups?: Group[]; withGroups?: boolean; disabled?: boolean; placeholder?: string;
  onChange: (countries: string[], groups: string[]) => void;
}) {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const matches = useMemo(() => {
    const s = q.trim().toLowerCase();
    const gs = withGroups ? allGroups.filter((g) => !groups.includes(g.id) && (!s || g.name.toLowerCase().includes(s))).map((g) => ({ kind: 'g' as const, id: g.id, name: `${g.name} (group of ${g.countries.length})` })) : [];
    const cs = COUNTRIES.filter(([c, n]) => !countries.includes(c) && (!s || n.toLowerCase().includes(s) || c.toLowerCase() === s)).map(([c, n]) => ({ kind: 'c' as const, id: c, name: `${n} (${c})` }));
    return [...gs, ...cs].slice(0, 40);
  }, [q, countries, groups, allGroups, withGroups]);
  const add = (m: (typeof matches)[number]) => {
    if (m.kind === 'g') onChange(countries, [...groups, m.id]); else onChange([...countries, m.id], groups);
    setQ(''); box.current?.querySelector('input')?.focus();
  };
  return (
    <div className="fld wide cpick" ref={box} onBlur={(e) => { if (!box.current?.contains(e.relatedTarget as Node)) setOpen(false); }}>
      <label htmlFor={id}>{label}</label>
      <div className="cpick-box">
        {groups.map((g) => <span key={g} className="cpick-tag grp">{allGroups.find((x) => x.id === g)?.name ?? 'Deleted group'}{!disabled && <button type="button" aria-label="Remove" onClick={() => onChange(countries, groups.filter((x) => x !== g))}>×</button>}</span>)}
        {countries.map((c) => <span key={c} className="cpick-tag">{countryName(c)}{!disabled && <button type="button" aria-label={`Remove ${countryName(c)}`} onClick={() => onChange(countries.filter((x) => x !== c), groups)}>×</button>}</span>)}
        {!disabled && <input id={id} value={q} placeholder={countries.length || groups.length ? '' : placeholder} autoComplete="off" onFocus={() => setOpen(true)}
          onChange={(e) => { setQ(e.target.value); setOpen(true); }}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (matches[0]) add(matches[0]); } if (e.key === 'Backspace' && !q && countries.length) onChange(countries.slice(0, -1), groups); if (e.key === 'Escape') setOpen(false); }} />}
      </div>
      {open && !disabled && matches.length > 0 && (
        <ul className="cpick-list" role="listbox">
          {matches.map((m) => <li key={m.kind + m.id}><button type="button" className={m.kind === 'g' ? 'grp' : ''} onMouseDown={(e) => e.preventDefault()} onClick={() => add(m)}>{m.name}</button></li>)}
        </ul>
      )}
    </div>
  );
}

/** One country from the full list. */
export function CountrySelect({ id, label, value, onChange, extra = [], disabled }: { id: string; label: string; value: string; onChange: (v: string) => void; extra?: [string, string][]; disabled?: boolean }) {
  return (
    <label className="fld" htmlFor={id}>
      <span>{label}</span>
      <select id={id} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
        {extra.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        {!value && !extra.length && <option value="">Choose…</option>}
        {COUNTRIES.map(([c, n]) => <option key={c} value={c}>{n}</option>)}
      </select>
    </label>
  );
}
