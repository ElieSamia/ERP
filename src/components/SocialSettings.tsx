'use client';
import { useState } from 'react';
import { api } from '@/lib/client';
import type { SocialSettings as S } from '@/lib/social';
import { useToast } from './Toast';

/** The Facebook Page and Instagram business account posts go to, connected with a Meta access token. */
export function SocialSettings({ initial, cronUrl }: { initial: S; cronUrl: string }) {
  const [s, setS] = useState(initial);
  const [f, setF] = useState({ enabled: initial.enabled, pageId: initial.pageId, igId: initial.igId, token: '' });
  const [busy, setBusy] = useState('');
  const toast = useToast();
  const run = async (k: string, fn: () => Promise<void>) => { setBusy(k); try { await fn(); } catch (e) { toast((e as Error).message, 'err'); } finally { setBusy(''); } };
  return (
    <section className="sheet">
      <div className="cp" style={{ marginBottom: 8 }}><h2 style={{ margin: 0 }}>Social media accounts</h2><span className={`badge ${s.enabled && s.hasToken ? 'b-green' : ''}`}>{s.enabled && s.hasToken ? 'On' : 'Off'}</span></div>
      <p className="hint" style={{ marginTop: 0 }}>Posts from Marketing → Social posts go to this Facebook Page and its linked Instagram business account. In Meta’s Business settings, create a system user with access to the Page and the Instagram account, and generate a token with the permissions pages_manage_posts, pages_read_engagement, instagram_basic and instagram_content_publish.</p>
      <div className="grid">
        <label className="fld" htmlFor="so-p"><span>Facebook Page ID</span><input id="so-p" inputMode="numeric" value={f.pageId} onChange={(e) => setF({ ...f, pageId: e.target.value.trim() })} placeholder="1234567890" /></label>
        <label className="fld" htmlFor="so-i"><span>Instagram business account ID</span><input id="so-i" inputMode="numeric" value={f.igId} onChange={(e) => setF({ ...f, igId: e.target.value.trim() })} placeholder="17841400000000000" /></label>
        <label className="fld wide" htmlFor="so-t"><span>Access token {s.hasToken && <span className="muted">(saved; leave empty to keep it)</span>}</span><input id="so-t" type="password" autoComplete="off" value={f.token} onChange={(e) => setF({ ...f, token: e.target.value })} /></label>
      </div>
      <label className="tgl" style={{ margin: '8px 0' }}><input type="checkbox" checked={f.enabled} onChange={(e) => setF({ ...f, enabled: e.target.checked })} /> Post to social media from the ERP</label>
      {(s.pageName || s.igName) && <p className="hint">Connected: {s.pageName && <>Facebook Page <b>{s.pageName}</b></>}{s.pageName && s.igName && ', '}{s.igName && <>Instagram <b>@{s.igName}</b></>}</p>}
      <div className="addrow">
        <button className="btn primary" disabled={busy !== ''} onClick={() => run('save', async () => { setS(await api<S>('/api/social/settings', 'PUT', { ...f, token: f.token || undefined })); setF({ ...f, token: '' }); toast('Saved.'); })}>Save</button>
        <button className="btn" disabled={busy !== '' || !s.hasToken} onClick={() => run('check', async () => { const r = await api<{ page: string; instagram: string }>('/api/social/settings/check', 'POST'); setS({ ...s, pageName: r.page, igName: r.instagram }); toast(`Connected to ${r.page}${r.instagram ? ` and @${r.instagram}` : ''}.`); })}>{busy === 'check' ? 'Checking…' : 'Check connection'}</button>
      </div>
      <h3 className="sub3">Scheduled posts</h3>
      <p className="hint" style={{ marginTop: 0 }}>Scheduled posts go out when this address is called. Ask a scheduler (for example cron-job.org, free) to open it every 5 minutes; the key is your CRON_SECRET from Vercel. Posts due while it isn’t running go out the next time Marketing → Social posts is opened.</p>
      <code className="key" style={{ wordBreak: 'break-all' }}>{cronUrl}?key=YOUR_CRON_SECRET</code>
    </section>
  );
}
