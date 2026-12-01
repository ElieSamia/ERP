'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api } from '@/lib/client';
import { fmtDateTime } from '@/lib/constants';
import type { Channel, Media, Post, SocialSettings } from '@/lib/social';
import { DateInput } from './DateInput';
import { useToast } from './Toast';

const local = (iso: string) => { const d = iso ? new Date(iso) : new Date(Date.now() + 3600e3); return { date: d.toLocaleDateString('en-CA'), time: d.toTimeString().slice(0, 5) }; };

/** Write once, preview for each channel, then publish now, schedule, or keep as a draft. */
export function SocialPostEditor({ initial, settings }: { initial?: Post; settings: SocialSettings }) {
  const [p, setP] = useState<Post | undefined>(initial);
  const [text, setText] = useState(initial?.text ?? '');
  const [media, setMedia] = useState<Media | null>(initial?.media ?? null);
  const [channels, setChannels] = useState<Channel[]>(initial?.channels ?? ['facebook', ...(settings.igId ? ['instagram' as Channel] : [])]);
  const [at, setAt] = useState(local(initial?.scheduledAt ?? ''));
  const [busy, setBusy] = useState('');
  const toast = useToast();
  const router = useRouter();
  const locked = !!p && !['draft', 'scheduled', 'failed'].includes(p.status);
  const connected = settings.hasToken || settings.hasThreads || settings.hasX;
  const pic = media ? `/api/public/social-media/${media.token}` : '';
  const body = (when: 'draft' | 'schedule') => ({ text, mediaToken: media?.token ?? '', channels, when, scheduledAt: new Date(`${at.date}T${at.time}:00`).toISOString() });
  async function save(when: 'draft' | 'schedule', thenPublish = false) {
    setBusy(thenPublish ? 'pub' : when);
    try {
      let r = p ? await api<Post>(`/api/social/posts/${p.id}`, 'PATCH', body(when)) : await api<Post>('/api/social/posts', 'POST', body(when));
      if (thenPublish) r = await api<Post>(`/api/social/posts/${r.id}/publish`, 'POST');
      setP(r);
      toast(thenPublish ? (r.status === 'published' ? 'Published.' : r.status === 'partial' ? 'Published on some channels; see below.' : 'Not published; see below.') : when === 'schedule' ? `Scheduled for ${fmtDateTime(r.scheduledAt)}.` : 'Draft saved.');
      if (!p) router.replace(`/marketing/social/${r.id}`);
    } catch (e) { toast((e as Error).message, 'err'); } finally { setBusy(''); }
  }
  async function upload(f: File) {
    setBusy('up');
    try { const fd = new FormData(); fd.append('file', f); const r = await fetch('/api/social/media', { method: 'POST', body: fd }); const j = await r.json(); if (!r.ok) throw new Error(j.error); setMedia(j); }
    catch (e) { toast((e as Error).message, 'err'); } finally { setBusy(''); }
  }
  const toggle = (c: Channel) => setChannels(channels.includes(c) ? channels.filter((x) => x !== c) : [...channels, c]);
  return (
    <div className="socgrid">
      <section className="sheet">
        <h2>{p ? 'Post' : 'New post'}</h2>
        <label className="fld" htmlFor="sp-t"><span>Text</span><textarea id="sp-t" rows={8} value={text} disabled={locked} onChange={(e) => setText(e.target.value)} placeholder="Summer in Montenegro: 7 nights from $985 per person. Message us to book!" /></label>
        <p className="hint" style={{ textAlign: 'right', margin: '2px 0 8px' }}>{text.length} characters{[channels.includes('x') && text.length > 280 && 'X allows 280', channels.includes('threads') && text.length > 500 && 'Threads allows 500', channels.includes('instagram') && text.length > 2200 && 'Instagram allows 2,200'].filter(Boolean).map((m) => ` (${m})`).join('')}</p>
        <div className="addrow">
          {!locked && <label className="btn">{busy === 'up' ? 'Uploading…' : media ? 'Change picture…' : 'Add a picture…'}<input type="file" accept="image/jpeg,image/png" className="sr" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) upload(f); }} /></label>}
          {media && !locked && <button className="linkbtn" onClick={() => setMedia(null)}>Remove picture</button>}
          {media && <span className="muted" style={{ fontSize: 13 }}>{media.name} ({Math.round(media.size / 1024)} KB)</span>}
        </div>
        <fieldset className="fld" style={{ border: 0, padding: 0, marginTop: 10 }}><legend><span>Post to</span></legend>
          <div className="chips">
            <label className={`chip ${channels.includes('facebook') ? 'on' : ''}`}><input type="checkbox" className="sr" disabled={locked} checked={channels.includes('facebook')} onChange={() => toggle('facebook')} />Facebook{settings.pageName ? `: ${settings.pageName}` : ''}</label>
            <label className={`chip ${channels.includes('instagram') ? 'on' : ''}`}><input type="checkbox" className="sr" disabled={locked || !settings.igId} checked={channels.includes('instagram')} onChange={() => toggle('instagram')} />Instagram{settings.igName ? `: @${settings.igName}` : !settings.igId ? ' (not connected)' : ''}</label>
            <label className={`chip ${channels.includes('threads') ? 'on' : ''}`}><input type="checkbox" className="sr" disabled={locked || !settings.hasThreads} checked={channels.includes('threads')} onChange={() => toggle('threads')} />Threads{settings.threadsName ? `: @${settings.threadsName}` : !settings.hasThreads ? ' (not connected)' : ''}</label>
            <label className={`chip ${channels.includes('x') ? 'on' : ''}`}><input type="checkbox" className="sr" disabled={locked || !settings.hasX} checked={channels.includes('x')} onChange={() => toggle('x')} />X{settings.xName ? `: @${settings.xName}` : !settings.hasX ? ' (not connected)' : ''}</label>
          </div></fieldset>
        {!locked && <>
          <div className="grid" style={{ marginTop: 10 }}>
            <label className="fld" htmlFor="sp-d"><span>Publish on</span><DateInput id="sp-d" value={at.date} onChange={(v) => setAt({ ...at, date: v })} /></label>
            <label className="fld" htmlFor="sp-h"><span>At (your time)</span><input id="sp-h" type="time" value={at.time} onChange={(e) => setAt({ ...at, time: e.target.value })} /></label>
          </div>
          <div className="addrow">
            <button className="btn" disabled={busy !== ''} onClick={() => save('draft')}>{busy === 'draft' ? 'Saving…' : 'Save draft'}</button>
            <button className="btn" disabled={busy !== '' || !channels.length} onClick={() => save('schedule')}>{busy === 'schedule' ? 'Scheduling…' : 'Schedule'}</button>
            <button className="btn primary" disabled={busy !== '' || !channels.length} onClick={() => save('draft', true)}>{busy === 'pub' ? 'Publishing…' : 'Publish now'}</button>
          </div>
          {!(settings.enabled && connected) && <p className="banner" style={{ display: 'block' }}>Social media isn’t connected yet: drafts can be written now; publishing needs Settings → Social media accounts.</p>}
        </>}
        {p && Object.keys(p.results).length > 0 && <>
          <h3 className="sub3">Results</h3>
          <ul className="hl">{p.channels.map((c) => { const r = p.results[c]; return r ? (
            <li key={c}><b>{({ facebook: 'Facebook', instagram: 'Instagram', threads: 'Threads', x: 'X' } as Record<string, string>)[c]}</b><span className={r.ok ? '' : 'late'}>{r.ok ? `Published ${fmtDateTime(r.at)}` : 'Failed'}</span>
              {r.ok && r.url && <a className="linkbtn" href={r.url} target="_blank" rel="noopener noreferrer">View post</a>}{r.error && <small>{r.error}</small>}</li>) : null; })}</ul>
          {(p.status === 'partial' || p.status === 'failed') && <button className="btn primary" disabled={busy !== ''} onClick={async () => { setBusy('pub'); try { setP(await api<Post>(`/api/social/posts/${p.id}/publish`, 'POST')); } catch (e) { toast((e as Error).message, 'err'); } finally { setBusy(''); } }}>Retry the failed channels</button>}
        </>}
      </section>
      <section className="sheet">
        <h2>Preview</h2>
        {channels.includes('facebook') && <div className="socprev fb"><div className="sp-h"><b>{settings.pageName || 'Your Page'}</b><small>Just now</small></div>{text && <p>{text}</p>}{pic && <img src={pic} alt="" />}</div>}
        {channels.includes('instagram') && <div className="socprev ig"><div className="sp-h"><b>{settings.igName ? `@${settings.igName}` : 'your account'}</b></div>{pic ? <img src={pic} alt="" /> : <div className="sp-need">Instagram needs a picture</div>}{text && <p><b>{settings.igName || 'you'}</b> {text}</p>}</div>}
        {channels.includes('threads') && <div className="socprev"><div className="sp-h"><b>{settings.threadsName ? `@${settings.threadsName}` : 'Threads'}</b></div>{text && <p>{text.slice(0, 500)}</p>}{pic && <img src={pic} alt="" />}</div>}
        {channels.includes('x') && <div className="socprev"><div className="sp-h"><b>{settings.xName ? `@${settings.xName}` : 'X'}</b></div>{text && <p>{text.slice(0, 280)}{text.length > 280 && <span className="late"> …cut at 280</span>}</p>}{pic && <img src={pic} alt="" />}</div>}
        {!channels.length && <p className="muted">Choose a channel to see the preview.</p>}
      </section>
    </div>
  );
}
