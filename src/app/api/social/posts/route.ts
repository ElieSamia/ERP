import { db } from '@/lib/db';
import { handle, HttpError, requireUser } from '@/lib/api';
import { getPost, listPosts } from '@/lib/social';
import { postSchema, shapePost as shape } from '@/lib/socialpost';

export async function GET() {
  return handle(async () => { await requireUser(); return listPosts(); });
}
export async function POST(req: Request) {
  return handle(async () => {
    const user = await requireUser();
    const b = postSchema.parse(await req.json());
    const doc = await shape(b);
    const r = await (await db()).collection('socialposts').insertOne({ ...doc, results: {}, createdBy: user.name, createdAt: new Date() });
    return getPost(String(r.insertedId));
  });
}
