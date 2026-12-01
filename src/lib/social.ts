import { createHmac, randomBytes } from 'crypto';
import { promises as fs } from 'fs';
import path from 'path';
import { ObjectId, type Document, type WithId } from 'mongodb';
import { del, get, put } from '@vercel/blob';
import { db } from './db';
import { HttpError } from './api';
import { decrypt, encrypt } from './mail';
import { storageReady, storeOpts } from './attachments';

/**
 * Social media posting: write once, publish to the Facebook Page and the Instagram business account (Meta Graph
 * API), now or at a scheduled time. Pictures get an unguessable public link so Meta can fetch them; everything
 * else stays private. Scheduled posts go out when /api/cron/social runs (or when Marketing → Social posts opens).
 */
export type Channel = 'facebook' | 'instagram' | 'threads' | 'x';
export const CHANNELS: [Channel, string][] = [['facebook', 'Facebook'], ['instagram', 'Instagram'], ['threads', 'Threads'], ['x', 'X']];
export type SocialSettings = {
  enabled: boolean; pageId: string; igId: string; pageName: string; igName: string; hasToken: boolean;
  threadsId: string; threadsName: string; hasThreads: boolean; threadsWarning: string; xName: string; hasX: boolean;
};
export type Media = { token: string; kind: 'image'; type: string; name: string; size: number };
export type Result = { ok: boolean; id?: string; url?: string; error?: string; at: string };
export type Post = {
  id: string; text: string; media: Media | null; channels: Channel[]; status: 'draft' | 'scheduled' | 'publishing' | 'published' | 'partial' | 'failed';
  scheduledAt: string; publishedAt: string; results: Partial<Record<Channel, Result>>; createdBy: string; createdAt: string;
};
const base = () => process.env.META_GRAPH_BASE || 'https://graph.facebook.com/v21.0';

export async function getSocialSettings(): Promise<SocialSettings> {
  const s = await (await db()).collection<{ _id: string } & Document>('settings').findOne({ _id: 'social' });
  return {
    enabled: !!s?.enabled, pageId: s?.pageId ?? '', igId: s?.igId ?? '', pageName: s?.pageName ?? '', igName: s?.igName ?? '', hasToken: !!s?.tokenEnc,
    threadsId: s?.threadsId ?? '', threadsName: s?.threadsName ?? '', hasThreads: !!s?.threadsTokenEnc, threadsWarning: s?.threadsWarning ?? '',
    xName: s?.xName ?? '', hasX: !!(s?.xKeyEnc && s?.xSecretEnc && s?.xTokenEnc && s?.xTokenSecretEnc),
  };
}
export type SocialInput = { enabled: boolean; pageId: string; igId: string; token?: string; threadsId?: string; threadsToken?: string; xApiKey?: string; xApiSecret?: string; xToken?: string; xTokenSecret?: string };
export async function saveSocialSettings(v: SocialInput) {
  const enc = (x?: string) => (x ? encrypt(x.trim()) : undefined);
  const set: Record<string, unknown> = { enabled: v.enabled, pageId: v.pageId, igId: v.igId, threadsId: v.threadsId ?? '' };
  for (const [k, val] of Object.entries({ tokenEnc: enc(v.token), xKeyEnc: enc(v.xApiKey), xSecretEnc: enc(v.xApiSecret), xTokenEnc: enc(v.xToken), xTokenSecretEnc: enc(v.xTokenSecret) })) if (val) set[k] = val;
  if (v.threadsToken) { set.threadsTokenEnc = encrypt(v.threadsToken.trim()); set.threadsTokenAt = new Date(); set.threadsWarning = ''; }
  await (await db()).collection<{ _id: string }>('settings').updateOne({ _id: 'social' }, { $set: set }, { upsert: true });
  return getSocialSettings();
}
const raw = async () => (await (await db()).collection<{ _id: string } & Document>('settings').findOne({ _id: 'social' })) ?? ({} as Document);

/* ---------- Threads (graph.threads.net): token in the query; renewed before its 60 days run out ---------- */
const tBase = () => process.env.THREADS_API_BASE || 'https://graph.threads.net/v1.0';
async function threadsToken() {
  const s = await raw();
  if (!s.threadsTokenEnc) throw new HttpError(400, 'Threads isn’t connected: add its token in Settings → Social media accounts.');
  const at = s.threadsTokenAt instanceof Date ? s.threadsTokenAt.getTime() : 0;
  if (Date.now() - at > 45 * 864e5) {
    try {
      const r = await fetch(`${tBase()}/refresh_access_token?grant_type=th_refresh_token&access_token=${encodeURIComponent(decrypt(s.threadsTokenEnc))}`, { signal: AbortSignal.timeout(20000) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.access_token) throw new Error(j.error?.message || `error ${r.status}`);
      await (await db()).collection<{ _id: string }>('settings').updateOne({ _id: 'social' }, { $set: { threadsTokenEnc: encrypt(j.access_token), threadsTokenAt: new Date(), threadsWarning: '' } });
      return String(j.access_token);
    } catch (e) {
      await (await db()).collection<{ _id: string }>('settings').updateOne({ _id: 'social' }, { $set: { threadsWarning: `The Threads token couldn’t be renewed (${(e as Error).message}). Generate a new one and save it.` } });
    }
  }
  return decrypt(s.threadsTokenEnc);
}
async function threads(p: string, params: Record<string, string> = {}, method = 'GET') {
  const q = new URLSearchParams({ ...params, access_token: await threadsToken() });
  const r = await fetch(`${tBase()}/${p}${method === 'GET' ? `?${q}` : ''}`, { method, ...(method === 'POST' ? { body: q, headers: { 'Content-Type': 'application/x-www-form-urlencoded' } } : {}), signal: AbortSignal.timeout(20000) })
    .catch(() => { throw new HttpError(502, 'Couldn’t reach Threads. Try again in a moment.'); });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) throw new HttpError(502, `Threads: ${j.error?.error_user_msg || j.error?.message || `error ${r.status}`}`);
  return j;
}

/* ---------- X (api.x.com): every request signed with OAuth 1.0a (HMAC-SHA1) using the four keys ---------- */
const xBase = () => process.env.X_API_BASE || 'https://api.x.com';
const pct = (v: string) => encodeURIComponent(v).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
export function oauth1(method: string, url: string, k: { key: string; secret: string; token: string; tokenSecret: string }, nonce = randomBytes(16).toString('hex'), ts = String(Math.floor(Date.now() / 1000))) {
  const u = new URL(url);
  const o: Record<string, string> = { oauth_consumer_key: k.key, oauth_nonce: nonce, oauth_signature_method: 'HMAC-SHA1', oauth_timestamp: ts, oauth_token: k.token, oauth_version: '1.0' };
  const all = [...Object.entries(o), ...[...u.searchParams.entries()]].map(([a, b]) => [pct(a), pct(b)]).sort((a, b) => (a[0] === b[0] ? a[1].localeCompare(b[1]) : a[0].localeCompare(b[0])));
  const baseStr = [method.toUpperCase(), pct(`${u.origin}${u.pathname}`), pct(all.map(([a, b]) => `${a}=${b}`).join('&'))].join('&');
  o.oauth_signature = createHmac('sha1', `${pct(k.secret)}&${pct(k.tokenSecret)}`).update(baseStr).digest('base64');
  return `OAuth ${Object.entries(o).map(([a, b]) => `${pct(a)}="${pct(b)}"`).join(', ')}`;
}
async function xKeys() {
  const s = await raw();
  if (!(s.xKeyEnc && s.xSecretEnc && s.xTokenEnc && s.xTokenSecretEnc)) throw new HttpError(400, 'X isn’t connected: add its four keys in Settings → Social media accounts.');
  return { key: decrypt(s.xKeyEnc), secret: decrypt(s.xSecretEnc), token: decrypt(s.xTokenEnc), tokenSecret: decrypt(s.xTokenSecretEnc) };
}
async function x(method: string, p: string, body?: unknown, form?: FormData) {
  const url = `${xBase()}${p}`;
  const r = await fetch(url, { method, headers: { Authorization: oauth1(method, url, await xKeys()), ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: form ?? (body ? JSON.stringify(body) : undefined), signal: AbortSignal.timeout(30000) })
    .catch(() => { throw new HttpError(502, 'Couldn’t reach X. Try again in a moment.'); });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || (j.errors && !j.data)) throw new HttpError(502, `X: ${j.detail || j.errors?.[0]?.message || j.title || `error ${r.status}`}${r.status === 402 ? ' (add credits to your X developer account)' : ''}`);
  return j;
}
async function graph(p: string, init: { method?: string; body?: Record<string, unknown> } = {}) {
  const s = await (await db()).collection<{ _id: string } & Document>('settings').findOne({ _id: 'social' });
  if (!s?.tokenEnc) throw new HttpError(400, 'Connect the social media accounts under Settings first.');
  const r = await fetch(`${base()}/${p}`, {
    method: init.method ?? 'GET', headers: { Authorization: `Bearer ${decrypt(s.tokenEnc)}`, 'Content-Type': 'application/json' },
    body: init.body ? JSON.stringify(init.body) : undefined, signal: AbortSignal.timeout(30000),
  }).catch((e) => { throw new HttpError(502, `Couldn’t reach Meta (${(e as Error).name === 'TimeoutError' ? 'no answer within 30 seconds' : 'network problem'}). Try again in a moment.`); });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) throw new HttpError(502, `Meta: ${j.error?.error_user_msg || j.error?.message || `error ${r.status}`}`);
  return j;
}
/** Checks the token reaches the Page and the Instagram account, and remembers their names. */
export async function checkSocial() {
  const s = await getSocialSettings();
  if (!(s.hasToken && s.pageId) && !s.hasThreads && !s.hasX) throw new HttpError(400, 'Enter the details of at least one account first.');
  const page = s.hasToken && s.pageId ? await graph(`${s.pageId}?fields=name`) : null;
  const ig = s.hasToken && s.igId ? await graph(`${s.igId}?fields=username`) : null;
  const th = s.hasThreads ? await threads('me', { fields: 'username' }) : null;
  const xu = s.hasX ? await x('GET', '/2/users/me') : null;
  await (await db()).collection<{ _id: string }>('settings').updateOne({ _id: 'social' }, { $set: { pageName: page?.name ?? '', igName: ig?.username ?? '', threadsName: th?.username ?? '', xName: xu?.data?.username ?? '' } });
  return { page: (page?.name as string) ?? '', instagram: (ig?.username as string) ?? '', threads: (th?.username as string) ?? '', x: (xu?.data?.username as string) ?? '' };
}

/* ---------- Pictures ---------- */
export async function saveMedia(name: string, type: string, buf: Buffer): Promise<Media> {
  if (!/^image\/(jpeg|png)$/.test(type)) throw new HttpError(400, 'Use a JPEG or PNG picture.');
  if (buf.length > 4 * 1024 * 1024) throw new HttpError(400, 'Pictures up to 4 MB.');
  const token = randomBytes(18).toString('hex');
  const file = `${token}.${type === 'image/png' ? 'png' : 'jpg'}`;
  let where: string;
  if (process.env.SOCIAL_DIR) { await fs.mkdir(process.env.SOCIAL_DIR, { recursive: true }); where = path.join(process.env.SOCIAL_DIR, file); await fs.writeFile(where, buf); }
  else {
    if (!storageReady()) throw new HttpError(400, 'File storage isn’t connected, so pictures can’t be saved.');
    where = (await put(`social/${file}`, buf, { access: 'private', addRandomSuffix: true, contentType: type, ...storeOpts() })).pathname;
  }
  const m: Media = { token, kind: 'image', type, name: name.slice(0, 120), size: buf.length };
  await (await db()).collection('socialmedia').insertOne({ ...m, path: where, at: new Date() });
  return m;
}
export async function readMedia(token: string) {
  if (!/^[0-9a-f]{36}$/.test(token)) return null;
  const m = await (await db()).collection('socialmedia').findOne({ token });
  if (!m) return null;
  if (process.env.SOCIAL_DIR) return { type: String(m.type), buf: await fs.readFile(String(m.path)) };
  const r = await get(String(m.path), { access: 'private', ...storeOpts() });
  if (!r || r.statusCode !== 200) return null;
  return { type: String(m.type), buf: Buffer.from(await new Response(r.stream).arrayBuffer()) };
}
export async function dropMedia(token: string) {
  const col = (await db()).collection('socialmedia');
  const m = await col.findOne({ token });
  if (!m) return;
  if (process.env.SOCIAL_DIR) await fs.unlink(String(m.path)).catch(() => null); else await del(String(m.path), storeOpts()).catch(() => null);
  await col.deleteOne({ _id: m._id });
}

/* ---------- Posts ---------- */
const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : '');
export const toPost = (d: WithId<Document>): Post => ({
  id: String(d._id), text: d.text ?? '', media: d.media ?? null, channels: d.channels ?? [], status: d.status, scheduledAt: iso(d.scheduledAt),
  publishedAt: iso(d.publishedAt), results: d.results ?? {}, createdBy: d.createdBy ?? '', createdAt: iso(d.createdAt),
});
export async function getPost(id: string) {
  const d = ObjectId.isValid(id) ? await (await db()).collection('socialposts').findOne({ _id: new ObjectId(id) }) : null;
  return d ? toPost(d) : null;
}
export async function listPosts() {
  return (await (await db()).collection('socialposts').find({}).sort({ scheduledAt: -1, createdAt: -1 }).limit(300).toArray()).map(toPost);
}
/** What each channel needs, checked before scheduling or publishing. */
export function checkPost(p: { text: string; media: Media | null; channels: Channel[] }, s: SocialSettings) {
  if (!p.channels.length) return 'Choose at least one channel.';
  if (!p.text.trim() && !p.media) return 'Write something or add a picture.';
  if (p.channels.includes('instagram')) {
    if (!(s.igId && s.hasToken)) return 'Instagram isn’t connected: add the Instagram account ID and token in Settings → Social media accounts.';
    if (!p.media) return 'Instagram posts need a picture.';
    if (p.media.type !== 'image/jpeg') return 'Instagram accepts JPEG pictures: save the picture as .jpg.';
    if (p.text.length > 2200) return 'Instagram captions are up to 2,200 characters.';
  }
  if (p.channels.includes('facebook') && !(s.pageId && s.hasToken)) return 'Facebook isn’t connected: add the Page ID and token in Settings → Social media accounts.';
  if (p.channels.includes('threads')) {
    if (!s.hasThreads) return 'Threads isn’t connected: add its token in Settings → Social media accounts.';
    if (p.text.length > 500) return 'Threads posts are up to 500 characters.';
  }
  if (p.channels.includes('x')) {
    if (!s.hasX) return 'X isn’t connected: add its four keys in Settings → Social media accounts.';
    if (p.text.length > 280) return 'X posts are up to 280 characters.';
  }
  if (!s.enabled) return 'Social media isn’t switched on: switch it on in Settings → Social media accounts.';
  return '';
}

/** Publishes to every chosen channel not yet published (so a retry only redoes what failed). */
export async function publish(id: string, appUrl: string) {
  const d = await db();
  const col = d.collection('socialposts');
  const claim = await col.findOneAndUpdate({ _id: new ObjectId(id), status: { $in: ['draft', 'scheduled', 'partial', 'failed'] } }, { $set: { status: 'publishing' } }, { returnDocument: 'before' });
  if (!claim) throw new HttpError(409, 'This post is already being published or is published.');
  const post = toPost(claim);
  const s = await getSocialSettings();
  const err = checkPost(post, s);
  if (err) { await col.updateOne({ _id: claim._id }, { $set: { status: claim.status } }); throw new HttpError(400, err); }
  const pic = post.media ? `${appUrl}/api/public/social-media/${post.media.token}` : '';
  const results = { ...post.results };
  for (const ch of post.channels) {
    if (results[ch]?.ok) continue;
    try {
      if (ch === 'facebook') {
        const r = pic ? await graph(`${s.pageId}/photos`, { method: 'POST', body: { url: pic, caption: post.text } }) : await graph(`${s.pageId}/feed`, { method: 'POST', body: { message: post.text } });
        const pid = String(r.post_id ?? r.id);
        results.facebook = { ok: true, id: pid, url: `https://www.facebook.com/${pid}`, at: new Date().toISOString() };
      } else if (ch === 'threads') {
        const c = await threads(`${s.threadsId || 'me'}/threads`, pic ? { media_type: 'IMAGE', image_url: pic, text: post.text } : { media_type: 'TEXT', text: post.text }, 'POST');
        // A picture takes Threads a moment to process: wait until the container is ready.
        if (pic) for (let i = 0; i < 10; i++) { const st = await threads(String(c.id), { fields: 'status' }).catch(() => ({ status: 'FINISHED' })); if (st.status === 'FINISHED') break; if (st.status === 'ERROR') throw new HttpError(502, 'Threads couldn’t process the picture.'); await new Promise((r) => setTimeout(r, 1500)); }
        const r = await threads(`${s.threadsId || 'me'}/threads_publish`, { creation_id: String(c.id) }, 'POST');
        const link = await threads(String(r.id), { fields: 'permalink' }).catch(() => ({}));
        results.threads = { ok: true, id: String(r.id), url: String(link.permalink ?? ''), at: new Date().toISOString() };
      } else if (ch === 'x') {
        let mediaId = '';
        if (post.media) {
          const m = await readMedia(post.media.token);
          if (!m) throw new HttpError(400, 'The picture is no longer available.');
          const fd = new FormData();
          fd.append('media', new Blob([new Uint8Array(m.buf)], { type: m.type }), post.media.name || 'picture.jpg');
          fd.append('media_category', 'tweet_image');
          const up = await x('POST', '/2/media/upload', undefined, fd);
          mediaId = String(up.data?.id ?? up.media_id_string ?? '');
        }
        const r = await x('POST', '/2/tweets', { text: post.text, ...(mediaId ? { media: { media_ids: [mediaId] } } : {}) });
        results.x = { ok: true, id: String(r.data.id), url: `https://x.com/i/web/status/${r.data.id}`, at: new Date().toISOString() };
      } else {
        const c = await graph(`${s.igId}/media`, { method: 'POST', body: { image_url: pic, caption: post.text } });
        const r = await graph(`${s.igId}/media_publish`, { method: 'POST', body: { creation_id: c.id } });
        const link = await graph(`${r.id}?fields=permalink`).catch(() => ({}));
        results.instagram = { ok: true, id: String(r.id), url: String(link.permalink ?? ''), at: new Date().toISOString() };
      }
    } catch (e) { results[ch] = { ok: false, error: (e as Error).message, at: new Date().toISOString() }; }
  }
  const oks = post.channels.filter((c) => results[c]?.ok).length;
  const status = oks === post.channels.length ? 'published' : oks ? 'partial' : 'failed';
  await col.updateOne({ _id: claim._id }, { $set: { results, status, ...(oks ? { publishedAt: new Date() } : {}) } });
  return getPost(id);
}
/** Posts whose time has come. Returns how many were attempted. */
export async function publishDue(appUrl: string) {
  const due = await (await db()).collection('socialposts').find({ status: 'scheduled', scheduledAt: { $lte: new Date() } }).limit(20).toArray();
  for (const p of due) await publish(String(p._id), appUrl).catch((e) => console.error('Scheduled post failed', e));
  return due.length;
}
