import { z } from 'zod';
import { db } from '@/lib/db';
import { handle } from '@/lib/api';
import { audit } from '@/lib/audit';
import { mailReady } from '@/lib/mail';
import { issueStaffReset } from '@/lib/staffreset';

const schema = z.object({ email: z.string().trim().toLowerCase().email('Enter your email address.') });

/** Staff “Forgot your password?”: the same answer whether or not the address exists; at most one link per 10 minutes. */
export async function POST(req: Request) {
  return handle(async () => {
    const { email } = schema.parse(await req.json());
    const done = { ok: true, message: 'If this email belongs to an active user, we’ve sent a link to choose a new password. It expires in one hour. Check your inbox and spam folder.' };
    if (!(await mailReady())) return { ok: false, message: 'Emails can’t be sent at the moment. Ask an administrator for a new password link (Settings → Users).' };
    const u = await (await db()).collection('users').findOne({ email, active: true });
    if (!u) { await audit({ kind: 'sign-in', action: 'Password reset asked for an unknown email', who: '', whoId: '', target: email }); return done; }
    if (u.resetRequestedAt instanceof Date && Date.now() - u.resetRequestedAt.getTime() < 10 * 60 * 1000) return done;
    await issueStaffReset(String(u._id), new URL(req.url).origin, true);
    await audit({ kind: 'sign-in', action: 'Password reset link sent', who: String(u.name), whoId: String(u._id), target: email });
    return done;
  });
}
