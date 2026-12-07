import { handle, requireUser } from '@/lib/api';
import { cancelRecon } from '@/lib/recon';
import { cancelSchema } from '@/lib/schemas';

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const user = await requireUser();
    return cancelRecon((await params).id, cancelSchema.parse(await req.json()).reason, user.name);
  });
}
