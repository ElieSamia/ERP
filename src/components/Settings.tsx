'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api } from '@/lib/client';
import { fmtDateTime } from '@/lib/constants';
import type { Company, StaffUser } from '@/lib/types';
import { TextField, TextArea, SelectField } from './Fields';
import { useToast } from './Toast';

export function CompanyForm({ initial, canEdit }: { initial: Company; canEdit: boolean }) {
  const [c, setC] = useState(initial);
  const [saved, setSaved] = useState(initial);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const router = useRouter();
  const dirty = JSON.stringify(c) !== JSON.stringify(saved);
  const set = (k: keyof Company) => (v: string) => setC({ ...c, [k]: v });
  async function save() {
    setBusy(true);
    try { const r = await api<Company>('/api/settings', 'PUT', c); setC(r); setSaved(r); toast('Company details saved.'); router.refresh(); }
    catch (e) { toast((e as Error).message, 'err'); } finally { setBusy(false); }
  }
  return (
    <section className="sheet" style={{ marginBottom: 16 }}>
      <h2>Company</h2>
      <div className="grid">
        <TextField id="co-name" label="Company name" wide value={c.name} onChange={set('name')} disabled={!canEdit} />
        <TextField id="co-phone" label="Phone" value={c.phone} onChange={set('phone')} disabled={!canEdit} />
        <TextField id="co-email" label="Email" type="email" value={c.email} onChange={set('email')} disabled={!canEdit} />
        <TextArea id="co-address" label="Address" value={c.address} onChange={set('address')} disabled={!canEdit} />
        <TextField id="co-fin" label="Financial number (Ministry of Finance)" value={c.financialNo} onChange={set('financialNo')} disabled={!canEdit} />
        <TextField id="co-vat" label="VAT registration number" value={c.vatNo} onChange={set('vatNo')} disabled={!canEdit} />
        <TextField id="co-cr" label="Commercial register number" value={c.commercialReg} onChange={set('commercialReg')} disabled={!canEdit} />
      </div>
      {canEdit ? (
        <div className="addrow">
          <button className="btn primary" onClick={save} disabled={busy || !dirty}>{busy ? 'Saving…' : 'Save'}</button>
          {dirty && <button className="btn" onClick={() => setC(saved)}>Discard</button>}
        </div>
      ) : <p className="hint">Only administrators can change these details.</p>}
    </section>
  );
}

export function UsersPanel({ initial, meId, roles = [] }: { initial: StaffUser[]; meId: string; roles?: { id: string; name: string }[] }) {
  const [users, setUsers] = useState(initial);
  const [n, setN] = useState({ name: '', email: '', role: 'staff', roleId: 'staff-full', password: '' });
  const accessOf = (u: { role: string; roleId?: string }) => (u.role === 'admin' ? 'admin' : u.roleId || 'staff-full');
  const accessName = (u: { role: string; roleId?: string }) => (u.role === 'admin' ? 'Administrator' : roles.find((r) => r.id === accessOf(u))?.name ?? 'Staff');
  const options: [string, string][] = [['admin', 'Administrator (everything, including Settings)'], ...roles.map((r) => [r.id, r.name] as [string, string])];
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  async function add() {
    setBusy(true);
    try { setUsers(await api<StaffUser[]>('/api/users', 'POST', n)); toast(`${n.name} can now sign in.`); setN({ name: '', email: '', role: 'staff', roleId: n.roleId, password: '' }); }
    catch (e) { toast((e as Error).message, 'err'); } finally { setBusy(false); }
  }
  async function patch(id: string, body: Partial<StaffUser>) {
    try { setUsers(await api<StaffUser[]>(`/api/users/${id}`, 'PATCH', body)); toast('User updated.'); }
    catch (e) { toast((e as Error).message, 'err'); }
  }
  return (
    <section className="sheet">
      <h2>Staff users</h2>
      <div className="table-wrap">
        <table>
          <thead><tr><th>Name</th><th>Email</th><th>Access</th><th>Last sign-in</th><th>Status</th><th><span className="sr">Actions</span></th></tr></thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id}>
                <td><strong>{u.name}</strong>{u.id === meId && <span className="muted"> (you)</span>}</td>
                <td>{u.email}</td>
                <td>{u.id === meId ? accessName(u) :
                  <select aria-label={`Access for ${u.name}`} value={accessOf(u)} onChange={(e) => patch(u.id, e.target.value === 'admin' ? { role: 'admin' } : { role: 'staff', roleId: e.target.value })}>
                    {options.map(([k, l]) => <option key={k} value={k}>{k === 'admin' ? 'Administrator' : l}</option>)}
                  </select>}</td>
                <td>{u.lastLogin ? fmtDateTime(u.lastLogin) : 'Never'}</td>
                <td>{u.active ? <span className="badge b-green">Active</span> : <span className="badge">Inactive</span>}{u.twoStep && <span className="badge b-accent" style={{ marginLeft: 4 }} title="Signs in with a code from an authenticator app">Two-step</span>}</td>
                <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                  {u.twoStep && u.id !== meId && <button className="btn" onClick={async () => { if (!window.confirm(`Turn off two-step sign-in for ${u.name}? Use this only if they lost their phone and recovery codes; they can turn it on again.`)) return; try { setUsers(await api<StaffUser[]>(`/api/users/${u.id}/two-step`, 'DELETE')); toast(`Two-step sign-in reset for ${u.name}.`); } catch (e) { toast((e as Error).message, 'err'); } }}>Reset two-step</button>}{' '}
                  {u.id !== meId && u.active && <button className="btn" onClick={async () => { if (!window.confirm(`Send ${u.name} a link to choose a new password? Their current password keeps working until they do.`)) return; try { const r = await api<{ url: string; emailed: boolean; email: string }>(`/api/users/${u.id}/reset`, 'POST'); if (r.emailed) toast(`Link emailed to ${r.email}. It expires in one hour.`); else window.prompt('Email isn’t set up, so copy this link and send it to them. It expires in one hour:', r.url); } catch (e) { toast((e as Error).message, 'err'); } }}>New password link</button>}{' '}
                  {u.id !== meId && <button className="btn" onClick={() => patch(u.id, { active: !u.active })}>{u.active ? 'Deactivate' : 'Activate'}</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <h3 className="sub3">Add a staff user</h3>
      <div className="grid">
        <TextField id="nu-name" label="Name" value={n.name} onChange={(v) => setN({ ...n, name: v })} />
        <TextField id="nu-email" label="Email" type="email" value={n.email} onChange={(v) => setN({ ...n, email: v })} />
        <SelectField id="nu-role" label="Access" value={n.role === 'admin' ? 'admin' : n.roleId} options={options} onChange={(v) => setN(v === 'admin' ? { ...n, role: 'admin' } : { ...n, role: 'staff', roleId: v })} />
        <TextField id="nu-pass" label="Temporary password, at least 10 characters" type="password" value={n.password} onChange={(v) => setN({ ...n, password: v })} />
      </div>
      <div className="addrow"><button className="btn primary" onClick={add} disabled={busy}>{busy ? 'Adding…' : 'Add user'}</button></div>
      <p className="hint">Share the temporary password privately. Changing passwords from the app comes in a later phase.</p>
    </section>
  );
}
