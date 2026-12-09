import { z } from 'zod';
import { hash } from 'bcryptjs';
import { db } from '@/lib/db';
import { handle, HttpError } from '@/lib/api';
import { audit } from '@/lib/audit';
import { userByResetToken } from '@/lib/staffreset';

const schema = z.object({ token: z.string().min(10), password: z.string().min(10, 'Use a password of at least 10 characters.').max(200) });

export async function POST(req: Request) {
  return handle(async () => {
    const { token, password } = schema.parse(await req.json());
    const u = await userByResetToken(token);
    if (!u) throw new HttpError(410, 'This link has expired or was already used. Ask for a new one from the sign-in page.');
    await (await db()).collection('users').updateOne({ _id: u._id }, { $set: { passwordHash: await hash(password, 12), passwordChangedAt: new Date() }, $unset: { resetHash: '', resetExpires: '', failedLogins: '', lockedUntil: '' } });
    await audit({ kind: 'sign-in', action: 'Password changed with a reset link', who: String(u.name), whoId: String(u._id), target: String(u.email) });
    return { ok: true };
  });
}
