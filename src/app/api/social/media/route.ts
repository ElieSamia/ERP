import { handle, HttpError, requireUser } from '@/lib/api';
import { saveMedia } from '@/lib/social';

/** A picture for a post (JPEG or PNG, up to 4 MB). */
export async function POST(req: Request) {
  return handle(async () => {
    await requireUser();
    const form = await req.formData().catch(() => { throw new HttpError(400, 'Send the picture as an upload.'); });
    const f = form.get('file');
    if (!(f instanceof File)) throw new HttpError(400, 'Choose a picture.');
    return saveMedia(f.name, f.type, Buffer.from(await f.arrayBuffer()));
  });
}
