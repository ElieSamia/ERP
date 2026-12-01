'use client';
import { useState } from 'react';
import { api } from '@/lib/client';
import type { SocialSettings as S } from '@/lib/social';
import { useToast } from './Toast';

/** The Facebook Page and Instagram business account posts go to, connected with a Meta access token. */
export function SocialSettings({ initial, cronUrl }: { initial: S; cronUrl: string }) {
  const [s, setS] = useState(initial);
  const blank = { token: '', threadsToken: '', xApiKey: '', xApiSecret: '', xToken: '', xTokenSecret: '' };
  const [f, setF] = useState({ enabled: initial.enabled, pageId: initial.pageId, igId: initial.igId, threadsId: initial.threadsId, ...blank });
  const on = s.enabled && (s.hasToken || s.hasThreads || s.hasX);
  const [busy, setBusy] = useState('');
  const toast = useToast();
  const run = async (k: string, fn: () => Promise<void>) => { setBusy(k); try { await fn(); } catch (e) { toast((e as Error).message, 'err'); } finally { setBusy(''); } };
  return (
    <section className="sheet">
      <div className="cp" style={{ marginBottom: 8 }}><h2 style={{ margin: 0 }}>Social media accounts</h2><span className={`badge ${on ? 'b-green' : ''}`}>{on ? 'On' : 'Off'}</span></div>
      <p className="hint" style={{ marginTop: 0 }}>Posts from Marketing → Social posts go to this Facebook Page and its linked Instagram business account. In Meta’s Business settings, create a system user with access to the Page and the Instagram account, and generate a token with the permissions pages_manage_posts, pages_read_engagement, instagram_basic and instagram_content_publish.</p>
      <div className="grid">
        <label className="fld" htmlFor="so-p"><span>Facebook Page ID</span><input id="so-p" inputMode="numeric" value={f.pageId} onChange={(e) => setF({ ...f, pageId: e.target.value.trim() })} placeholder="1234567890" /></label>
        <label className="fld" htmlFor="so-i"><span>Instagram business account ID</span><input id="so-i" inputMode="numeric" value={f.igId} onChange={(e) => setF({ ...f, igId: e.target.value.trim() })} placeholder="17841400000000000" /></label>
        <label className="fld wide" htmlFor="so-t"><span>Access token {s.hasToken && <span className="muted">(saved; leave empty to keep it)</span>}</span><input id="so-t" type="password" autoComplete="off" value={f.token} onChange={(e) => setF({ ...f, token: e.target.value })} /></label>
      </div>
      <h3 className="sub3">Threads</h3>
      <p className="hint" style={{ marginTop: 0 }}>From a Meta app with the Threads API: the Threads user ID and a long-lived token with threads_basic and threads_content_publish. The ERP renews it automatically before its 60 days run out.</p>
      {s.threadsWarning && <p className="banner err" style={{ display: 'block' }}>{s.threadsWarning}</p>}
      <div className="grid">
        <label className="fld" htmlFor="so-th"><span>Threads user ID</span><input id="so-th" inputMode="numeric" value={f.threadsId} onChange={(e) => setF({ ...f, threadsId: e.target.value.trim() })} /></label>
        <label className="fld" htmlFor="so-tt"><span>Threads token {s.hasThreads && <span className="muted">(saved)</span>}</span><input id="so-tt" type="password" autoComplete="off" value={f.threadsToken} onChange={(e) => setF({ ...f, threadsToken: e.target.value })} /></label>
      </div>
      <h3 className="sub3">X</h3>
      <p className="hint" style={{ marginTop: 0 }}>From your X developer account (pay-per-use credits needed: about $0.015 a post, $0.20 with a link): the app’s API key and secret, and the access token and secret generated for your own account with Read and write permission.</p>
      <div className="grid">
        <label className="fld" htmlFor="so-xk"><span>API key {s.hasX && <span className="muted">(saved)</span>}</span><input id="so-xk" type="password" autoComplete="off" value={f.xApiKey} onChange={(e) => setF({ ...f, xApiKey: e.target.value })} /></label>
        <label className="fld" htmlFor="so-xs"><span>API key secret</span><input id="so-xs" type="password" autoComplete="off" value={f.xApiSecret} onChange={(e) => setF({ ...f, xApiSecret: e.target.value })} /></label>
        <label className="fld" htmlFor="so-xt"><span>Access token</span><input id="so-xt" type="password" autoComplete="off" value={f.xToken} onChange={(e) => setF({ ...f, xToken: e.target.value })} /></label>
        <label className="fld" htmlFor="so-xts"><span>Access token secret</span><input id="so-xts" type="password" autoComplete="off" value={f.xTokenSecret} onChange={(e) => setF({ ...f, xTokenSecret: e.target.value })} /></label>
      </div>
      <label className="tgl" style={{ margin: '8px 0' }}><input type="checkbox" checked={f.enabled} onChange={(e) => setF({ ...f, enabled: e.target.checked })} /> Post to social media from the ERP</label>
      {(s.pageName || s.igName || s.threadsName || s.xName) && <p className="hint">Connected: {[s.pageName && `Facebook Page ${s.pageName}`, s.igName && `Instagram @${s.igName}`, s.threadsName && `Threads @${s.threadsName}`, s.xName && `X @${s.xName}`].filter(Boolean).join(', ')}</p>}
      <div className="addrow">
        <button className="btn primary" disabled={busy !== ''} onClick={() => run('save', async () => { const body = Object.fromEntries(Object.entries(f).filter(([k, v]) => !(k in blank) || v)); setS(await api<S>('/api/social/settings', 'PUT', body)); setF({ ...f, ...blank }); toast('Saved.'); })}>Save</button>
        <button className="btn" disabled={busy !== '' || !(s.hasToken || s.hasThreads || s.hasX)} onClick={() => run('check', async () => { const r = await api<{ page: string; instagram: string; threads: string; x: string }>('/api/social/settings/check', 'POST'); setS({ ...s, pageName: r.page, igName: r.instagram, threadsName: r.threads, xName: r.x }); toast(`Connected: ${[r.page, r.instagram && `@${r.instagram}`, r.threads && `Threads @${r.threads}`, r.x && `X @${r.x}`].filter(Boolean).join(', ')}.`); })}>{busy === 'check' ? 'Checking…' : 'Check connection'}</button>
      </div>
      <h3 className="sub3">Scheduled posts</h3>
      <p className="hint" style={{ marginTop: 0 }}>Scheduled posts go out when this address is called. Ask a scheduler (for example cron-job.org, free) to open it every 5 minutes; the key is your CRON_SECRET from Vercel. Posts due while it isn’t running go out the next time Marketing → Social posts is opened.</p>
      <code className="key" style={{ wordBreak: 'break-all' }}>{cronUrl}?key=YOUR_CRON_SECRET</code>
    </section>
  );
}
