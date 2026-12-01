import { ObjectId } from 'mongodb';
import { db } from '@/lib/db';
import { handle, HttpError, requireUser } from '@/lib/api';
import { dropMedia, getPost } from '@/lib/social';
import { postSchema, shapePost } from '@/lib/socialpost';

const editable = ['draft', 'scheduled', 'failed'];

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => { await requireUser(); const p = await getPost((await params).id); if (!p) throw new HttpError(404, 'Post not found.'); return p; });
}
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    await requireUser();
    const id = (await params).id;
    const p = await getPost(id);
    if (!p) throw new HttpError(404, 'Post not found.');
    if (!editable.includes(p.status)) throw new HttpError(409, 'A published post can’t be changed here; edit it on Facebook or Instagram.');
    const doc = await shapePost(postSchema.parse(await req.json()));
    await (await db()).collection('socialposts').updateOne({ _id: new ObjectId(id) }, { $set: { ...doc, results: {} } });
    return getPost(id);
  });
}
export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    await requireUser();
    const id = (await params).id;
    const p = await getPost(id);
    if (!p) throw new HttpError(404, 'Post not found.');
    if (p.status === 'publishing') throw new HttpError(409, 'This post is being published right now.');
    await (await db()).collection('socialposts').deleteOne({ _id: new ObjectId(id) });
    // A published post stays on Facebook and Instagram; only the ERP's copy and picture go.
    if (p.media && !(await (await db()).collection('socialposts').findOne({ 'media.token': p.media.token }))) await dropMedia(p.media.token);
    return { ok: true };
  });
}
