import { handle, requireUser } from '@/lib/api';
import { checkSocial } from '@/lib/social';

export async function POST() {
  return handle(async () => { await requireUser('admin'); return checkSocial(); });
}
