import { ObjectId } from 'mongodb';
import { db } from '@/lib/db';
import { redirect } from 'next/navigation';
import { getPortalCtx, getRoles, listPortalUsers } from '@/lib/portal';
import { PortalUsersPanel } from '@/components/PortalAdmin';
import { VisaApprovalSetting } from '@/components/VisaApprovalSetting';
import { getApproval } from '@/lib/visareq';

export default async function PortalTeam() {
  const ctx = await getPortalCtx();
  if (!ctx) redirect('/portal/login');
  if (ctx.perms.manageUsers !== 'yes') return <div className="empty">Only your account admin can manage people.</div>;
  const [users, all] = await Promise.all([listPortalUsers(ctx.contactId), getRoles()]);
  const both = ctx.contactType === 'agency' && (await (await db()).collection('contacts').findOne({ _id: new ObjectId(ctx.contactId) }, { projection: { alsoSupplier: 1 } }))?.alsoSupplier === true;
  const roles = all.filter((r) => r.side === (both ? 'customer' : ctx.side));
  const supplierRoles = both ? all.filter((r) => r.side === 'supplier') : undefined;
  return (
    <>
      <div className="cp"><div className="crumbs"><h1 style={{ fontSize: 'inherit' }}>Team</h1></div></div>
      <PortalUsersPanel contactId={ctx.contactId} contactName={ctx.contactName} initial={users} roles={roles} endpoint="/api/portal/team" selfId={ctx.userId} supplierRoles={supplierRoles} />
      {ctx.side === 'customer' && <VisaApprovalSetting endpoint="/api/portal/visas/approval" initial={await getApproval(ctx.contactId)} who="portal" canEdit />}
      <section className="sheet" style={{ marginTop: 16 }}>
        <h2>What each role can do</h2>
        <div className="table-wrap"><table>
          <thead><tr><th>Role</th><th>Description</th></tr></thead>
          <tbody>{[...roles, ...(supplierRoles ?? [])].map((r) => <tr key={r.id}><td><strong>{r.name}</strong></td><td>{r.desc}</td></tr>)}</tbody>
        </table></div>
      </section>
    </>
  );
}
