import { handle, oid, requireUser } from '@/lib/api';
import { audit } from '@/lib/audit';
import { logActivity } from '@/lib/activity';
import { issueStaffReset } from '@/lib/staffreset';

/** An administrator sends a colleague a link to choose a new password (and sees the link, to share it another way). */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const me = await requireUser('admin');
    const id = (await params).id;
    oid(id);
    const r = await issueStaffReset(id, new URL(req.url).origin, false);
    await logActivity('user', id, me.name, `New password link ${r.emailed ? 'emailed' : 'created'} by an administrator.`);
    await audit({ kind: 'settings', action: 'New password link for a user', who: me.name, whoId: me.sub, target: r.email });
    return r;
  });
}
