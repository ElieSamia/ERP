import { z } from 'zod';
import { handle, requireUser } from '@/lib/api';
import { getSocialSettings, saveSocialSettings } from '@/lib/social';

export async function GET() {
  return handle(async () => { await requireUser('admin'); return getSocialSettings(); });
}
export async function PUT(req: Request) {
  return handle(async () => {
    await requireUser('admin');
    const k = z.string().trim().max(1000).optional();
    const b = z.object({
      enabled: z.boolean(), pageId: z.string().trim().regex(/^\d*$/, 'The Page ID is a number.').max(30), igId: z.string().trim().regex(/^\d*$/, 'The Instagram account ID is a number.').max(30), token: k,
      threadsId: z.string().trim().regex(/^\d*$/, 'The Threads user ID is a number.').max(30).default(''), threadsToken: k, xApiKey: k, xApiSecret: k, xToken: k, xTokenSecret: k,
    }).parse(await req.json());
    return saveSocialSettings(b);
  });
}
