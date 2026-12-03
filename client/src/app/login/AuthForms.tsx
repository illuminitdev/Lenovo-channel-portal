'use client';

import { useState } from 'react';
import { login, registerAccount } from '@/lib/actions';
import { ActionForm, Submit } from '@/components/forms';
import { PasswordInput } from '@/components/PasswordInput';

export function AuthForms({
  productName,
  programmeName,
  companies = [],
}: {
  productName: string;
  programmeName: string;
  companies?: string[];
}) {
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [role, setRole] = useState<'PARTNER' | 'REVIEWER'>('PARTNER');
  const [companyChoice, setCompanyChoice] = useState<string>(companies[0] ?? '__other__');
  const isOtherCompany = companyChoice === '__other__';

  if (mode === 'signup') {
    return (
      <div className="login-form">
        <p className="login-eyebrow">{programmeName}</p>
        <h2>Create account</h2>
        <p className="login-lead">Request access to join your company workspace.</p>
        <ActionForm key="signup" action={registerAccount}>
          <div className="field">
            <label htmlFor="signup-name">Full name</label>
            <input id="signup-name" name="name" type="text" autoComplete="name" required maxLength={80} placeholder="Alex Morgan" />
          </div>
          <div className="field">
            <label htmlFor="signup-email">Email Address</label>
            <input id="signup-email" name="email" type="email" autoComplete="email" required placeholder="you@company.com" />
          </div>
          <div className="field">
            <label htmlFor="signup-role">Account type</label>
            <select id="signup-role" name="role" value={role} onChange={(e) => setRole(e.target.value as 'PARTNER' | 'REVIEWER')}>
              <option value="PARTNER">Partner marketer</option>
              <option value="REVIEWER">Programme reviewer</option>
            </select>
          </div>
          {role === 'PARTNER' && (
            <>
              <div className="field">
                <label htmlFor="signup-company">Company</label>
                <select
                  id="signup-company"
                  name={isOtherCompany ? undefined : 'company'}
                  value={companyChoice}
                  onChange={(e) => setCompanyChoice(e.target.value)}
                  required={!isOtherCompany}
                >
                  {companies.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                  <option value="__other__">Other</option>
                </select>
              </div>
              {isOtherCompany && (
                <div className="field">
                  <label htmlFor="signup-company-other">Company name</label>
                  <input
                    id="signup-company-other"
                    name="company"
                    type="text"
                    autoComplete="organization"
                    required
                    maxLength={80}
                    placeholder="Acme Ltd"
                  />
                </div>
              )}
            </>
          )}
          <div className="field">
            <label htmlFor="signup-password">Password</label>
            <PasswordInput id="signup-password" name="password" autoComplete="new-password" placeholder="At least 8 characters" minLength={8} />
          </div>
          <div className="login-submit">
            <Submit>Request access</Submit>
          </div>
        </ActionForm>

        <p className="muted small spaced">
          Already have an account?{' '}
          <button type="button" className="textbutton" onClick={() => setMode('login')}>
            Log in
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
          <input id="login-email" name="email" type="email" autoComplete="username" required placeholder="you@company.com" />
        </div>
        <div className="field">
          <label htmlFor="login-password">Password</label>
          <PasswordInput id="login-password" name="password" />
        </div>
        <div className="login-submit">
          <Submit>Sign in →</Submit>
        </div>
      </ActionForm>

      <p className="muted small spaced">
        No account yet?{' '}
        <button type="button" className="textbutton" onClick={() => setMode('signup')}>
          Create account
        </button>
      </p>
    </div>
  );
}
