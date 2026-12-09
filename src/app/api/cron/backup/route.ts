import { NextResponse } from 'next/server';
import { makeBackup } from '@/lib/backup';

export const maxDuration = 60;

/**
 * The daily run, called by Vercel Cron (vercel.json): the backup, then visa documents past their retention period
 * (the visas themselves are kept). Vercel sends the CRON_SECRET; nobody else can trigger it.
 */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get('authorization') !== `Bearer ${secret}`) return NextResponse.json({ error: 'Not allowed.' }, { status: 401 });
  let visaPurged = -1;
  try { visaPurged = await (await import('@/lib/visadesk')).purgeVisaDocs(); } catch (e) { console.error('Visa retention failed', e); }
  try { const b = await makeBackup('daily', 'Daily schedule'); return NextResponse.json({ ok: true, name: b.name, docs: b.docs, visaPurged }); }
  catch (e) { console.error('Daily backup failed', e); return NextResponse.json({ error: (e as Error).message, visaPurged }, { status: 500 }); }
}
