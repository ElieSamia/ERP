import { readMedia } from '@/lib/social';

/** A post's picture, at an unguessable address, so Facebook and Instagram can fetch it when publishing. */
export async function GET(_req: Request, { params }: { params: Promise<{ token: string }> }) {
  const m = await readMedia((await params).token);
  if (!m) return new Response('Not found', { status: 404 });
  return new Response(new Uint8Array(m.buf), { headers: { 'Content-Type': m.type, 'Cache-Control': 'public, max-age=86400', 'X-Robots-Tag': 'noindex' } });
}
