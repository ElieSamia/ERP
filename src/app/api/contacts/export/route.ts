import { ObjectId } from 'mongodb';
import { db } from '@/lib/db';
import { handle, requireUser } from '@/lib/api';
import { listContacts } from '@/lib/queries';
import { CONTACT_TYPES, label } from '@/lib/constants';
import { audit } from '@/lib/audit';

export const maxDuration = 60;

/**
 * Contacts as an Excel file: the current search and filters (?q=&type=&tag=), or chosen contacts (?ids=a,b,c).
 * The columns are the ones the import reads, so a file can be edited and imported back.
 */
export async function GET(req: Request) {
  try {
    const user = await requireUser();
    const sp = new URL(req.url).searchParams;
    const ids = (sp.get('ids') ?? '').split(',').filter((x) => ObjectId.isValid(x)).slice(0, 1000);
    let rows: Record<string, unknown>[];
    if (ids.length) rows = await (await db()).collection('contacts').find({ _id: { $in: ids.map((x) => new ObjectId(x)) } }).sort({ name: 1 }).toArray();
    else {
      const list = await listContacts({ q: sp.get('q') ?? undefined, type: sp.get('type') ?? undefined, tag: sp.get('tag') ?? undefined, limit: 20000 });
      const byId = new Map((await (await db()).collection('contacts').find({ _id: { $in: list.map((c) => new ObjectId(c.id)) } }).toArray()).map((d) => [String(d._id), d]));
      rows = list.map((c) => byId.get(c.id) ?? {});
    }
    const ExcelJS = (await import('exceljs')).default;
    const wb = new ExcelJS.Workbook();
    wb.creator = 'Travel ERP';
    const ws = wb.addWorksheet('Contacts', { views: [{ state: 'frozen', ySplit: 1 }] });
    ws.columns = [
      { header: 'Name', key: 'name', width: 30 }, { header: 'Type', key: 'type', width: 14 }, { header: 'Email', key: 'email', width: 30 },
      { header: 'Phone', key: 'phone', width: 18 }, { header: 'City', key: 'city', width: 16 }, { header: 'Country', key: 'country', width: 16 },
      { header: 'Credit limit', key: 'creditLimit', width: 12 }, { header: 'Email offers (yes/no)', key: 'marketing', width: 12 },
      { header: 'WhatsApp offers', key: 'waMarketing', width: 12 }, { header: 'Tags', key: 'tags', width: 22 }, { header: 'Notes', key: 'notes', width: 40 },
    ];
    ws.getRow(1).font = { bold: true };
    for (const c of rows) {
      ws.addRow({
        name: c.name ?? '', type: label(CONTACT_TYPES, String(c.type ?? '')), email: c.email ?? '', phone: c.phone ?? '', city: c.city ?? '', country: c.country ?? '',
        creditLimit: Number(c.creditLimit) || 0, marketing: c.type === 'supplier' ? '' : c.marketing === 'no' ? 'no' : 'yes',
        waMarketing: c.type === 'supplier' ? '' : c.waMarketing === 'yes' ? 'yes' : 'no', tags: ((c.tags as string[]) ?? []).join(', '), notes: c.notes ?? '',
      });
    }
    ws.autoFilter = { from: 'A1', to: 'K1' };
    const buf = Buffer.from(await wb.xlsx.writeBuffer());
    await audit({ kind: 'settings', action: 'Contacts exported', who: user.name, whoId: user.sub, detail: `${rows.length} contact${rows.length === 1 ? '' : 's'}${ids.length ? ' (selected)' : sp.toString() ? ` (filter: ${sp.toString()})` : ' (all)'}` });
    return new Response(new Uint8Array(buf), { headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="contacts-${new Date().toISOString().slice(0, 10)}.xlsx"`, 'Cache-Control': 'no-store',
    } });
  } catch (e) { return handle(async () => { throw e; }); }
}
