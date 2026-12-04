import { z } from 'zod';
import { ObjectId } from 'mongodb';
import { db } from '@/lib/db';
import { handle, HttpError, requireUser } from '@/lib/api';
import { logActivity } from '@/lib/activity';
import { audit } from '@/lib/audit';

/**
 * Merges a supplier record into an agency (the same company entered twice): the agency becomes "also a supplier"
 * and takes over the supplier's orders, bills, payments, credit notes, products, expenses, booking services and
 * portal users; the supplier record is then removed. Journal entries follow their documents.
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const user = await requireUser('admin');
    const id = (await params).id;
    const { fromId } = z.object({ fromId: z.string() }).parse(await req.json());
    if (!ObjectId.isValid(id) || !ObjectId.isValid(fromId) || id === fromId) throw new HttpError(400, 'Choose the supplier record to merge.');
    const d = await db();
    const agency = await d.collection('contacts').findOne({ _id: new ObjectId(id) });
    const sup = await d.collection('contacts').findOne({ _id: new ObjectId(fromId) });
    if (!agency || agency.type !== 'agency') throw new HttpError(400, 'Merging is into an agency.');
    if (!sup || sup.type !== 'supplier') throw new HttpError(400, 'Choose a supplier record to merge in.');
    const n: Record<string, number> = {};
    n.orders = (await d.collection('purchases').updateMany({ supplierId: fromId }, { $set: { supplierId: id } })).modifiedCount;
    n.services = (await d.collection('bookings').updateMany({ 'lines.supplierId': fromId }, { $set: { 'lines.$[l].supplierId': id } }, { arrayFilters: [{ 'l.supplierId': fromId }] })).modifiedCount;
    n.products = (await d.collection('products').updateMany({ supplierId: fromId }, { $set: { supplierId: id } })).modifiedCount;
    n.expenses = (await d.collection('expenses').updateMany({ supplierId: fromId }, { $set: { supplierId: id } })).modifiedCount;
    n.credits = (await d.collection('credits').updateMany({ partnerId: fromId }, { $set: { partnerId: id } })).modifiedCount;
    await d.collection('moves').updateMany({ partnerId: fromId }, { $set: { partnerId: id } });
    await d.collection('moves').updateMany({ 'lines.partnerId': fromId }, { $set: { 'lines.$[l].partnerId': id } }, { arrayFilters: [{ 'l.partnerId': fromId }] });
    // The supplier's portal users keep their access, as the agency's selling side.
    const users = await d.collection('portalUsers').find({ contactId: fromId }).toArray();
    for (const u of users) await d.collection('portalUsers').updateOne({ _id: u._id }, { $set: { contactId: id, supplierRoleId: u.roleId, roleId: '' } });
    await d.collection('contacts').updateOne({ _id: agency._id }, { $set: { alsoSupplier: true, ...(sup.portalAccess === 'yes' ? { portalAccess: 'yes' } : {}) } });
    await d.collection('activity').updateMany({ model: 'contact', recordId: fromId }, { $set: { recordId: id } });
    await d.collection('contacts').deleteOne({ _id: sup._id });
    const text = `Supplier record “${sup.name}” merged in: ${n.orders} orders, ${n.services} bookings with its services, ${n.products} products, ${n.expenses} expenses, ${n.credits} credit notes, ${users.length} portal users.`;
    await logActivity('contact', id, user.name, text);
    await audit({ kind: 'users', action: 'Contacts merged', who: user.name, whoId: user.sub, target: String(agency.name), detail: text });
    return { ok: true, moved: { ...n, portalUsers: users.length } };
  });
}
