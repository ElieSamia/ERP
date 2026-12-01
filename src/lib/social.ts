import { randomBytes } from 'crypto';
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
export type Channel = 'facebook' | 'instagram';
export const CHANNELS: [Channel, string][] = [['facebook', 'Facebook'], ['instagram', 'Instagram']];
export type SocialSettings = { enabled: boolean; pageId: string; igId: string; pageName: string; igName: string; hasToken: boolean };
export type Media = { token: string; kind: 'image'; type: string; name: string; size: number };
export type Result = { ok: boolean; id?: string; url?: string; error?: string; at: string };
export type Post = {
  id: string; text: string; media: Media | null; channels: Channel[]; status: 'draft' | 'scheduled' | 'publishing' | 'published' | 'partial' | 'failed';
  scheduledAt: string; publishedAt: string; results: Partial<Record<Channel, Result>>; createdBy: string; createdAt: string;
};
const base = () => process.env.META_GRAPH_BASE || 'https://graph.facebook.com/v21.0';

export async function getSocialSettings(): Promise<SocialSettings> {
  const s = await (await db()).collection<{ _id: string } & Document>('settings').findOne({ _id: 'social' });
  return { enabled: !!s?.enabled, pageId: s?.pageId ?? '', igId: s?.igId ?? '', pageName: s?.pageName ?? '', igName: s?.igName ?? '', hasToken: !!s?.tokenEnc };
}
export async function saveSocialSettings(v: { enabled: boolean; pageId: string; igId: string; token?: string }) {
  await (await db()).collection<{ _id: string }>('settings').updateOne({ _id: 'social' }, { $set: { enabled: v.enabled, pageId: v.pageId, igId: v.igId, ...(v.token ? { tokenEnc: encrypt(v.token.trim()) } : {}) } }, { upsert: true });
  return getSocialSettings();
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
  if (!s.pageId) throw new HttpError(400, 'Enter the Facebook Page ID.');
  const page = await graph(`${s.pageId}?fields=name`);
  const ig = s.igId ? await graph(`${s.igId}?fields=username`) : null;
  await (await db()).collection<{ _id: string }>('settings').updateOne({ _id: 'social' }, { $set: { pageName: page.name ?? '', igName: ig?.username ?? '' } });
  return { page: page.name as string, instagram: (ig?.username as string) ?? '' };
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
    if (!s.igId) return 'Instagram isn’t connected: add the Instagram account ID in Settings → Social media accounts.';
    if (!p.media) return 'Instagram posts need a picture.';
    if (p.media.type !== 'image/jpeg') return 'Instagram accepts JPEG pictures: save the picture as .jpg.';
    if (p.text.length > 2200) return 'Instagram captions are up to 2,200 characters.';
  }
  if (p.channels.includes('facebook') && !s.pageId) return 'Facebook isn’t connected: add the Page ID in Settings → Social media accounts.';
  if (!s.enabled || !s.hasToken) return 'Social media isn’t switched on: connect it in Settings → Social media accounts.';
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
