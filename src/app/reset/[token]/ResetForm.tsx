'use client';
import { useState } from 'react';
import { api } from '@/lib/client';

export function ResetForm({ token, name }: { token: string; name: string }) {
  const [p1, setP1] = useState('');
  const [p2, setP2] = useState('');
  const [err, setErr] = useState('');
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  if (done) return <><p>Your password has been changed.</p><a className="btn primary" href="/login">Sign in</a></>;
  return (
    <form onSubmit={async (e) => {
      e.preventDefault(); setErr('');
      if (p1 !== p2) { setErr('The two passwords don’t match.'); return; }
      setBusy(true);
      try { await api('/api/auth/reset', 'POST', { token, password: p1 }); setDone(true); } catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
    }}>
      <p>Hello {name.split(' ')[0]}, choose a password of at least 10 characters.</p>
      {err && <p className="form-error" role="alert">{err}</p>}
      <label className="fld" htmlFor="p1"><span>New password</span><input id="p1" type="password" autoComplete="new-password" value={p1} onChange={(e) => setP1(e.target.value)} required minLength={10} /></label>
      <label className="fld" htmlFor="p2"><span>Repeat it</span><input id="p2" type="password" autoComplete="new-password" value={p2} onChange={(e) => setP2(e.target.value)} required minLength={10} /></label>
      <button className="btn primary" type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save the new password'}</button>
    </form>
  );
}
