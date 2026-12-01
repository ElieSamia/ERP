import { headers } from 'next/headers';
import { handle, requireUser } from '@/lib/api';
import { appUrl } from '@/lib/mail';
import { publish } from '@/lib/social';

export const maxDuration = 60;

/** Publishes now to every chosen channel (a retry only redoes the channels that failed). */
export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    await requireUser();
    return publish((await params).id, await appUrl(`https://${(await headers()).get('host')}`));
  });
}
