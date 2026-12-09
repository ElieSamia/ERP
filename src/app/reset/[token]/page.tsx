import { userByResetToken } from '@/lib/staffreset';
import { ResetForm } from './ResetForm';

export const dynamic = 'force-dynamic';

export default async function ResetPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const u = await userByResetToken(token);
  return (
    <div className="auth"><div className="auth-card">
      <h1>Choose a new password</h1>
      {u ? <ResetForm token={token} name={String(u.name)} /> : <><p>This link has expired or was already used.</p><p><a className="link" href="/login">Back to sign in</a>, then select “Forgot your password?” for a new link.</p></>}
    </div></div>
  );
}
