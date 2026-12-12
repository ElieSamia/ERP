'use client';
import type { Reach } from '@/lib/visareqroutes';

export type SendOpts = { to: 'client' | 'travellers'; travellerIds: string[]; email: boolean; whatsapp: boolean };
export const DEFAULT_SEND: SendOpts = { to: 'client', travellerIds: [], email: true, whatsapp: false };

/** Can this choice be sent? Every chosen traveller needs the email / phone for the chosen channels. */
export function sendProblem(o: SendOpts, reach: Reach | null): string {
  if (!o.email && !o.whatsapp) return 'Choose email, WhatsApp or both.';
  if (o.to === 'travellers') {
    const ts = (reach?.travellers ?? []).filter((t) => o.travellerIds.includes(t.id));
    if (!ts.length) return 'Choose at least one traveller.';
    const miss = ts.find((t) => (o.email && !t.email) || (o.whatsapp && !t.phone));
    if (miss) return `${miss.name} has no ${o.email && !miss.email ? 'email' : 'phone number'} on the request.`;
  }
  return '';
}

/** “Send to … by …”: the agency / company / customer, or chosen travellers; by email, WhatsApp, or both. */
export function SendTo({ value, onChange, reach, kind }: { value: SendOpts; onChange: (v: SendOpts) => void; reach: Reach | null; kind: string }) {
  if (!reach) return null;
  const set = (p: Partial<SendOpts>) => onChange({ ...value, ...p });
  const client = kind === 'customer' ? 'The customer' : kind === 'corporate' ? 'The company' : 'The agency';
  const c = reach.client;
  const clientHow = kind === 'customer' ? (c.email || 'no email on file') : c.portal ? `portal${c.email ? `, ${c.email}` : ''}` : (c.email || 'no email on file');
  const problem = sendProblem(value, reach);
  return (
    <div className="vsend">
      <div className="vsend-row"><b>Send to</b>
        <label className="chk"><input type="radio" checked={value.to === 'client'} onChange={() => set({ to: 'client' })} />{client}: {c.name} <span className="muted">({clientHow}{c.phone ? ` · ${c.phone}` : ''})</span></label>
        <label className="chk"><input type="radio" checked={value.to === 'travellers'} onChange={() => set({ to: 'travellers' })} />Traveller(s)</label>
      </div>
      {value.to === 'travellers' && <div className="vsend-row" style={{ paddingLeft: 16 }}>
        {reach.travellers.map((t) => {
          const none = !t.email && !t.phone;
          return <label key={t.id} className={`chk ${none ? 'muted' : ''}`} title={none ? 'No email or phone number was given on the request' : ''}>
            <input type="checkbox" disabled={none} checked={value.travellerIds.includes(t.id)}
              onChange={(e) => set({ travellerIds: e.target.checked ? [...value.travellerIds, t.id] : value.travellerIds.filter((x) => x !== t.id) })} />
            {t.name} <span className="muted">({[t.email || 'no email', t.phone || 'no phone'].join(' · ')})</span></label>;
        })}
      </div>}
      <div className="vsend-row"><b>By</b>
        <label className="chk"><input type="checkbox" checked={value.email} onChange={(e) => set({ email: e.target.checked })} />{value.to === 'client' && kind !== 'customer' ? 'Email / portal' : 'Email'}</label>
        <label className="chk"><input type="checkbox" checked={value.whatsapp} onChange={(e) => set({ whatsapp: e.target.checked })} />WhatsApp</label>
      </div>
      {problem && <p className="muted" style={{ margin: '4px 0 0', fontSize: 13, color: 'var(--danger, #b42318)' }}>{problem}</p>}
    </div>
  );
}

export type WaLink = { name: string; url: string; sent: boolean };
/** WhatsApp after sending: sent from the ERP, or open the chat with the message written; several recipients get a list. */
export function WaLinks({ links, onClose }: { links: WaLink[]; onClose: () => void }) {
  const open = links.filter((l) => !l.sent);
  if (open.length < 2) return null;
  return <div className="vcard" style={{ margin: '8px 0' }}>
    <b>Open WhatsApp for each person</b>
    <ul style={{ margin: '6px 0' }}>{open.map((l) => <li key={l.url}><a href={l.url} target="_blank" rel="noopener noreferrer">{l.name}</a></li>)}</ul>
    <button className="btn ghost" onClick={onClose}>Done</button>
  </div>;
}
