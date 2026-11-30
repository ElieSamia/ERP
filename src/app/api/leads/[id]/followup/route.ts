import { z } from 'zod';
import { db } from '@/lib/db';
import { handle, HttpError, oid, requireUser } from '@/lib/api';
import { logActivity } from '@/lib/activity';

const iso = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a valid date.');
const schema = z.object({
  action: z.enum(['done', 'undo']),
  next: z.object({ date: iso, note: z.string().trim().max(300).default('') }).optional(),
});
const dmy = (s: string) => `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}`;

/**
 * A follow-up marked done: noted in the opportunity's activity and cleared (or replaced by the next one).
 * Undo puts the previous follow-up back.
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const user = await requireUser();
    const id = (await params).id;
    const b = schema.parse(await req.json());
    const col = (await db()).collection('leads');
    const l = await col.findOne({ _id: oid(id) });
    if (!l) throw new HttpError(404, 'Opportunity not found.');
    if (b.action === 'undo') {
      const prev = l.lastFollowUp as { date: string; note: string } | undefined;
      if (!prev) throw new HttpError(409, 'There’s nothing to undo.');
      await col.updateOne({ _id: l._id }, { $set: { followUpDate: prev.date, followUpNote: prev.note }, $unset: { lastFollowUp: '' } });
      await logActivity('lead', id, user.name, `Follow-up of ${dmy(prev.date)} reopened.`);
    } else {
      if (!l.followUpDate) throw new HttpError(409, 'This opportunity has no follow-up to mark done.');
      const was = { date: String(l.followUpDate), note: String(l.followUpNote ?? '') };
      await col.updateOne({ _id: l._id }, { $set: { lastFollowUp: { ...was, doneAt: new Date(), by: user.name }, followUpDate: b.next?.date ?? '', followUpNote: b.next?.note ?? '' } });
      await logActivity('lead', id, user.name, `Follow-up done (due ${dmy(was.date)})${was.note ? `: ${was.note}` : ''}.${b.next ? ` Next follow-up ${dmy(b.next.date)}${b.next.note ? `: ${b.next.note}` : ''}.` : ''}`);
    }
    const r = await col.findOne({ _id: l._id }, { projection: { followUpDate: 1, followUpNote: 1, lastFollowUp: 1 } });
    return { followUpDate: r?.followUpDate ?? '', followUpNote: r?.followUpNote ?? '', canUndo: !!r?.lastFollowUp };
  });
}
