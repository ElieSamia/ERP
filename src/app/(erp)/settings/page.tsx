import { ObjectId } from 'mongodb';
import { db } from '@/lib/db';
import { getSession } from '@/lib/auth';
import { getCompany, listUsers } from '@/lib/queries';
import { CompanyForm, UsersPanel } from '@/components/Settings';
import { PricingForm } from '@/components/PricingForm';
import { getPricing } from '@/lib/bookings';
import { getFinance } from '@/lib/finance';
import { FinanceSettings } from '@/components/FinanceSettings';
import { MailSettings } from '@/components/MailSettings';
import { DocumentLayouts } from '@/components/DocumentLayouts';
import { TwoStepPanel } from '@/components/TwoStepPanel';
import { PasswordPanel } from '@/components/PasswordPanel';
import { WhatsAppSettings } from '@/components/WhatsAppSettings';
import { EnquirySettings } from '@/components/EnquirySettings';
import { EnquirySources } from '@/components/EnquirySources';
import { BackupPanel } from '@/components/BackupPanel';
import { RolesPanel } from '@/components/RolesPanel';
import { AuditPanel } from '@/components/AuditPanel';
import { SettingsNav } from '@/components/SettingsNav';
import { SocialSettings } from '@/components/SocialSettings';
import { getSocialSettings } from '@/lib/social';
import { listRoles } from '@/lib/roles';
import { SECTIONS } from '@/lib/settingsio';
import { listBackups } from '@/lib/backup';
import { listSources } from '@/lib/enquiries';
import { getEnquirySettings } from '@/lib/enquiry';
import { getWaSettings } from '@/lib/whatsapp';
import { appUrl } from '@/lib/mail';
import { headers } from 'next/headers';
import { AppearanceSettings } from '@/components/AppearanceSettings';
import { getAppearance, getBranding } from '@/lib/branding';
import { getMailSettings, recentEmails } from '@/lib/mail';

export default async function SettingsPage() {
  const user = (await getSession())!;
  const isAdmin = user.role === 'admin';
  const [company, users, pricing, finance, mail, log] = await Promise.all([getCompany(), isAdmin ? listUsers() : Promise.resolve([]), getPricing(), getFinance(), isAdmin ? getMailSettings() : null, isAdmin ? recentEmails() : []]);
  const me = await (await db()).collection('users').findOne({ _id: new ObjectId(user.sub) }, { projection: { totpEnabled: 1, recoveryHashes: 1 } });
  const twoStep = { enabled: !!me?.totpEnabled, recoveryLeft: (me?.recoveryHashes as string[] | undefined)?.length ?? 0 };
  return (
    <>
      <div className="cp"><div className="crumbs"><h1 style={{ fontSize: 'inherit' }}>Settings</h1></div></div>
      <div className="setlayout">
      <SettingsNav items={[['signin', 'My two-step sign-in'], ['company', 'Company'], ['pricing', 'Markups and pricing'], ['payments', 'Payments and VAT'],
        ...(isAdmin ? [['documents', 'Document layouts'], ['appearance', 'Appearance'], ...(mail ? [['email', 'Email sending'] as [string, string]] : []), ['enquiries', 'Enquiry sources'], ['form', 'Hosted enquiry form'],
          ['whatsapp', 'WhatsApp Business'], ['social', 'Social media accounts'], ['backups', 'Backups and transfer'], ['users', 'Users'], ['roles', 'Roles'], ['audit', 'Security audit log']] as [string, string][] : [])]} />
      <div className="setmain">
      <div id="s-signin" className="setanchor"><PasswordPanel /><TwoStepPanel initial={twoStep} /></div>
      <div id="s-company" className="setanchor"><CompanyForm initial={company} canEdit={isAdmin} /></div>
      <div id="s-pricing" className="setanchor"><PricingForm initial={pricing} canEdit={isAdmin} /></div>
      <div id="s-payments" className="setanchor"><FinanceSettings initial={finance} canEdit={isAdmin} /></div>
      {isAdmin && <div id="s-documents" className="setanchor"><DocumentLayouts initial={await getBranding()} company={company} /></div>}
      {isAdmin && <div id="s-appearance" className="setanchor"><AppearanceSettings initial={await getAppearance()} /></div>}
      {isAdmin && mail && <div id="s-email" className="setanchor"><MailSettings initial={mail} log={log} meEmail={user.email} /></div>}
      {isAdmin && <div id="s-enquiries" className="setanchor"><EnquirySources initial={await listSources()} endpoint={`${await appUrl(`https://${(await headers()).get('host')}`)}/api/public/enquiries`} /></div>}
      {isAdmin && <div id="s-form" className="setanchor"><EnquirySettings initial={await getEnquirySettings()} base={await appUrl(`https://${(await headers()).get('host')}`)} /></div>}
      {isAdmin && <div id="s-whatsapp" className="setanchor"><WhatsAppSettings initial={await getWaSettings()} webhookUrl={`${await appUrl(`https://${(await headers()).get('host')}`)}/api/whatsapp/webhook`} /></div>}
      {isAdmin && <div id="s-social" className="setanchor"><SocialSettings initial={await getSocialSettings()} cronUrl={`${await appUrl(`https://${(await headers()).get('host')}`)}/api/cron/social`} /></div>}
      {isAdmin && await (async () => { const b = await listBackups(); return <div id="s-backups" className="setanchor"><BackupPanel sections={SECTIONS.map(({ key, label, note }) => ({ key, label, note }))} initial={{ backups: b, scheduled: !!process.env.CRON_SECRET, lastDaily: b.find((x) => x.kind === 'daily')?.at ?? '' }} /></div>; })()}
      {isAdmin && await (async () => {
        const roles = await listRoles();
        const counts: Record<string, number> = {};
        for (const u of users) if (u.role !== 'admin') counts[u.roleId || 'staff-full'] = (counts[u.roleId || 'staff-full'] ?? 0) + 1;
        return <>
          <div id="s-users" className="setanchor"><UsersPanel initial={users} meId={user.sub} roles={roles.map((r) => ({ id: r.id, name: r.name }))} /></div>
          <div id="s-roles" className="setanchor"><RolesPanel initial={roles} counts={counts} /></div>
          <div id="s-audit" className="setanchor"><AuditPanel /></div>
        </>;
      })()}
      </div>
      </div>
    </>
  );
}
