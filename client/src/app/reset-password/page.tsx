import type { Metadata } from 'next';
import Link from 'next/link';
import { brand } from '@/lib/brand';
import { resetPasswordWithToken } from '@/lib/actions';
import { ActionForm, Submit } from '@/components/forms';
import { PasswordInput } from '@/components/PasswordInput';

export const metadata: Metadata = { title: 'Reset password' };

export default async function ResetPasswordPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const token = (await searchParams).token?.trim() || '';

  return (
    <div className="reset-page">
      <div className="reset-card">
        <div className="reset-brand">
          <img className="wordmark-logo" src={brand.logo} alt={brand.name} />
          <span className="brand-divider" aria-hidden="true" />
          <span className="brand-product">{brand.product}</span>
        </div>

        <div className="reset-body">
          <p className="login-eyebrow">{brand.programme}</p>
          <h1>Choose a new password</h1>
          <p className="login-lead">Enter a new password for your account (at least 8 characters).</p>

          {token ? (
            <ActionForm action={resetPasswordWithToken} resetOnSuccess>
              <input type="hidden" name="token" value={token} />
              <div className="field">
                <label htmlFor="reset-password">New password</label>
                <PasswordInput id="reset-password" name="newPassword" autoComplete="new-password" minLength={8} />
              </div>
              <div className="field">
                <label htmlFor="reset-confirm">Confirm new password</label>
                <PasswordInput id="reset-confirm" name="confirmPassword" autoComplete="new-password" minLength={8} />
              </div>
              <div className="login-submit">
                <Submit>Update password →</Submit>
              </div>
            </ActionForm>
          ) : (
            <p className="error" role="alert">
              This password reset link is missing or invalid. Please request a new one from the sign-in page.
            </p>
          )}

          <p className="muted small spaced">
            <Link href="/login">← Back to sign in</Link>
          </p>
        </div>
      </div>
    </div>
  );
}
