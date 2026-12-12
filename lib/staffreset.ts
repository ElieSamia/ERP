import { ObjectId } from 'mongodb';
import { db } from './db';
import { HttpError } from './api';
import { hashToken, newInvite } from './portal';
import { appUrl, layout, mailReady, sendMail } from './mail';
import { getCompany } from './queries';

/** New-password links for staff: random token, only its hash stored, one use, valid one hour. */
export async function issueStaffReset(userId: string, origin: string, selfService: boolean) {
  const col = (await db()).collection('users');
  const u = await col.findOne({ _id: new ObjectId(userId) });
  if (!u) throw new HttpError(404, 'User not found.');
  const inv = newInvite(1);
  const expires = new Date(Date.now() + 60 * 60 * 1000);
  await col.updateOne({ _id: u._id }, { $set: { resetHash: inv.hash, resetExpires: expires, resetRequestedAt: new Date() } });
  const url = `${await appUrl(origin)}/reset/${inv.token}`;
  let emailed = false;
  if (await mailReady()) {
    const company = (await getCompany()).name || 'the ERP';
    const m = await layout({
      heading: 'Choose a new password',
      paragraphs: [`Hello ${String(u.name).split(' ')[0]},`, `Use the button below to choose a new password for ${company}. The link works once and expires in one hour.`,
        selfService ? 'If you didn’t ask for this, ignore this email: your current password keeps working.' : 'An administrator sent you this link. Your current password keeps working until you choose a new one.'],
      button: { text: 'Choose a new password', url },
    });
    const r = await sendMail({ to: String(u.email), subject: `New password for ${company}`, ...m, kind: 'password-reset' });
    emailed = r.sent;
  }
  return { url, emailed, email: String(u.email) };
}
export async function userByResetToken(token: string) {
  const u = await (await db()).collection('users').findOne({ resetHash: hashToken(token) });
  if (!u || !(u.resetExpires instanceof Date) || u.resetExpires.getTime() < Date.now() || !u.active) return null;
  return u;
}
