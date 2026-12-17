'use client';

import { useState } from 'react';
import { login, requestPasswordReset } from '@/lib/actions';
import { ActionForm, Submit } from '@/components/forms';
import { PasswordInput } from '@/components/PasswordInput';

export function AuthForms({
  productName,
  programmeName,
  defaultEmail = '',
}: {
  productName: string;
  programmeName: string;
  defaultEmail?: string;
}) {
  const [mode, setMode] = useState<'login' | 'forgot'>('login');

  if (mode === 'forgot') {
    return (
      <div className="login-form">
        <p className="login-eyebrow">{programmeName}</p>
        <h2>Reset password</h2>
        <p className="login-lead">Enter your sign-in email and we’ll send you a reset link.</p>
        <ActionForm key="forgot" action={requestPasswordReset}>
          <div className="field">
            <label htmlFor="forgot-email">Email address</label>
            <input id="forgot-email" name="email" type="email" autoComplete="email" required placeholder="you@company.com" defaultValue={defaultEmail} />
          </div>
          <div className="login-submit">
            <Submit>Send reset link →</Submit>
          </div>
        </ActionForm>
        <p className="muted small spaced">
          Remembered your password?{' '}
          <button type="button" className="textbutton" onClick={() => setMode('login')}>
            Back to sign in
          </button>
        </p>
      </div>
    );
  }

  return (
    <div className="login-form">
      <p className="login-eyebrow">{programmeName}</p>
      <h2>Welcome to {productName}</h2>
      <p className="login-lead">Sign in to your workspace.</p>
      <ActionForm key="login" action={login}>
        <div className="field">
          <label htmlFor="login-email">Email address</label>
          <input id="login-email" name="email" type="email" autoComplete="username" required placeholder="you@company.com" defaultValue={defaultEmail} />
        </div>
        <div className="field">
          <label htmlFor="login-password">Password</label>
          <PasswordInput id="login-password" name="password" />
          <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 6 }}>
            <button type="button" className="textbutton small" onClick={() => setMode('forgot')}>
              Forgot password?
            </button>
          </div>
        </div>
        <div className="login-submit">
          <Submit>Sign in →</Submit>
        </div>
      </ActionForm>
    </div>
  );
}
