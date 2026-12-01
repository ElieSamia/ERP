import { NextResponse } from 'next/server';
import { appUrl } from '@/lib/mail';
import { publishDue } from '@/lib/social';

export const maxDuration = 60;

/**
 * Publishes scheduled posts whose time has come. Call it every few minutes from a scheduler, with the
 * CRON_SECRET as "Authorization: Bearer …" or as ?key=… (for schedulers that can't set headers).
 */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  const given = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '') ?? new URL(req.url).searchParams.get('key') ?? '';
  if (!secret || given !== secret) return NextResponse.json({ error: 'Not allowed.' }, { status: 401 });
  const n = await publishDue(await appUrl(`https://${req.headers.get('host')}`));
  return NextResponse.json({ ok: true, published: n });
}
