import { z } from 'zod';
import { compare, hash } from 'bcryptjs';
import { db } from '@/lib/db';
import { handle, HttpError, oid, requireUser } from '@/lib/api';
import { audit } from '@/lib/audit';

const schema = z.object({ current: z.string().min(1, 'Enter your current password.'), next: z.string().min(10, 'Use a new password of at least 10 characters.').max(200) });

/** Each person changes their own password, confirming the current one. */
export async function POST(req: Request) {
  return handle(async () => {
    const me = await requireUser();
    const { current, next } = schema.parse(await req.json());
    const col = (await db()).collection('users');
    const u = await col.findOne({ _id: oid(me.sub) });
    if (!u || !(await compare(current, String(u.passwordHash)))) throw new HttpError(400, 'Your current password isn’t right.');
    if (current === next) throw new HttpError(400, 'Choose a password different from the current one.');
    await col.updateOne({ _id: u._id }, { $set: { passwordHash: await hash(next, 12), passwordChangedAt: new Date() }, $unset: { resetHash: '', resetExpires: '' } });
    await audit({ kind: 'sign-in', action: 'Password changed', who: me.name, whoId: me.sub, target: String(u.email) });
    return { ok: true };
  });
}
