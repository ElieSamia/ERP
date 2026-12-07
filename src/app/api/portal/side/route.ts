import { cookies } from 'next/headers';
import { z } from 'zod';
import { handle, HttpError } from '@/lib/api';
import { requirePortal, SIDE_COOKIE } from '@/lib/portal';

/** Switches between buying (customer side) and selling (supplier side), for users who hold both roles. */
export async function POST(req: Request) {
  return handle(async () => {
    const ctx = await requirePortal();
    const { side } = z.object({ side: z.enum(['customer', 'supplier']) }).parse(await req.json());
    if (!ctx.sides.includes(side)) throw new HttpError(403, 'Your access doesn’t include that side.');
    (await cookies()).set(SIDE_COOKIE, side, { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/', maxAge: 60 * 60 * 24 * 180 });
    return { side };
  });
}
