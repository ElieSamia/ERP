import { z } from 'zod';
import { db } from './db';
import { HttpError } from './api';
import { CHANNELS, checkPost, getSocialSettings } from './social';

export const postSchema = z.object({
  text: z.string().max(5000).default(''),
  mediaToken: z.string().max(40).default(''),
  channels: z.array(z.enum(CHANNELS.map(([k]) => k) as ['facebook', 'instagram', 'threads', 'x'])).max(4),
  when: z.enum(['draft', 'schedule']),
  scheduledAt: z.string().default(''),
});

/** Validates a post and works out its status and time. */
export async function shapePost(b: z.infer<typeof postSchema>) {
  const media = b.mediaToken ? await (await db()).collection('socialmedia').findOne({ token: b.mediaToken }, { projection: { _id: 0, path: 0, at: 0 } }) : null;
  if (b.mediaToken && !media) throw new HttpError(400, 'That picture is no longer available. Upload it again.');
  const post = { text: b.text, media: media as never, channels: b.channels };
  if (b.when === 'schedule') {
    const at = new Date(b.scheduledAt);
    if (Number.isNaN(at.getTime())) throw new HttpError(400, 'Choose the date and time to publish.');
    if (at.getTime() < Date.now() - 60000) throw new HttpError(400, 'That time has passed. Choose a time in the future, or publish now.');
    const err = checkPost(post, await getSocialSettings());
    if (err) throw new HttpError(400, err);
    return { ...post, status: 'scheduled', scheduledAt: at };
  }
  return { ...post, status: 'draft', scheduledAt: null };
}
