import { z } from 'zod';
import { handle, requireUser } from '@/lib/api';
import { bothSides, reconcile } from '@/lib/recon';

/** Both sides for an agency that is also a supplier (?partnerId=). */
export async function GET(req: Request) {
  return handle(async () => { await requireUser(); return bothSides(String(new URL(req.url).searchParams.get('partnerId') ?? '')); });
}
export async function POST(req: Request) {
  return handle(async () => {
    const user = await requireUser();
    const b = z.object({
      partnerId: z.string().min(1), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a valid date.'),
      invoiceIds: z.array(z.string()).max(200), billIds: z.array(z.string()).max(200),
      amount: z.coerce.number().min(0).optional(), notes: z.string().trim().max(500).default(''),
    }).parse(await req.json());
    return reconcile(b.partnerId, b, user.name);
  });
}
