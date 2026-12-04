import { db } from './db';
import { getSession } from './auth';
import { accessFor, can } from './roles';
import type { Option } from './types';

/** What the visa setup pages need around the catalogue: the viewer's rights and the agency list. */
export async function visaViewer() {
  const me = await getSession();
  const a = me ? await accessFor(me.sub, me.role) : null;
  return { readOnly: !a || !can(a, 'visasetup', 'edit'), costs: !!a?.costs };
}
export async function listAgencies(): Promise<Option[]> {
  return (await (await db()).collection('contacts').find({ type: 'agency' }, { projection: { name: 1 } }).sort({ name: 1 }).toArray()).map((c) => ({ id: String(c._id), name: String(c.name) }));
}
