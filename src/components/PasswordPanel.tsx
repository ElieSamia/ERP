'use client';
import { useState } from 'react';
import { api } from '@/lib/client';
import { useToast } from './Toast';

/** Your account: change your own password. */
export function PasswordPanel() {
  const toast = useToast();
  const [f, setF] = useState({ current: '', next: '', again: '' });
  const [busy, setBusy] = useState(false);
  return (
    <section className="sheet" style={{ marginBottom: 16 }}>
      <h2 style={{ marginTop: 0 }}>Your account: password</h2>
      <form className="grid" onSubmit={async (e) => {
        e.preventDefault();
        if (f.next !== f.again) { toast('The two new passwords don’t match.', 'err'); return; }
        setBusy(true);
        try { await api('/api/account/password', 'POST', { current: f.current, next: f.next }); toast('Password changed.'); setF({ current: '', next: '', again: '' }); }
        catch (x) { toast((x as Error).message, 'err'); } finally { setBusy(false); }
      }}>
        <label className="fld"><span>Current password</span><input type="password" autoComplete="current-password" value={f.current} onChange={(e) => setF({ ...f, current: e.target.value })} required /></label>
        <label className="fld"><span>New password (10+ characters)</span><input type="password" autoComplete="new-password" minLength={10} value={f.next} onChange={(e) => setF({ ...f, next: e.target.value })} required /></label>
        <label className="fld"><span>Repeat the new password</span><input type="password" autoComplete="new-password" minLength={10} value={f.again} onChange={(e) => setF({ ...f, again: e.target.value })} required /></label>
        <div style={{ alignSelf: 'end' }}><button className="btn primary" type="submit" disabled={busy}>{busy ? 'Saving…' : 'Change password'}</button></div>
      </form>
    </section>
  );
}
