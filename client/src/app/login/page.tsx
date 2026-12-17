import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { brand } from '@/lib/brand';
import { getUser, homeFor } from '@/lib/session';
import { AuthForms } from './AuthForms';
import { LuChartNoAxesCombined, LuPlay, LuUsers } from 'react-icons/lu';

const journeyIcons = [LuChartNoAxesCombined, LuPlay, LuUsers];

export const metadata: Metadata = { title: 'Sign in' };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ email?: string }> }) {
  const invitedEmail = (await searchParams).email?.trim() || '';
  const user = await getUser().catch(() => null);
  if (user && (!invitedEmail || user.email.toLowerCase() === invitedEmail.toLowerCase())) {
    redirect(homeFor(user.role));
  }

  return (
    <div className="login-layout">
      <section className="login-brand">
        <div className="login-lockup">
          <img className="login-logo" src={brand.logo} alt={brand.name} />
          <span className="login-lockup-divider" aria-hidden="true" />
          <span className="login-product">{brand.product}</span>
        </div>

        <div className="login-hero">
          <h1>
            {brand.loginHeadline.map((line, i) => (
              <span key={line} className={i === brand.loginHeadline.length - 1 ? 'accent' : undefined}>
                {line}
              </span>
            ))}
          </h1>
          <p className="login-tagline">{brand.loginTagline}</p>

          <span className="login-rule" aria-hidden="true" />
          <ul className="login-journey">
            {brand.journey.map((step, i) => {
              const Icon = journeyIcons[i % journeyIcons.length];
              return (
                <li key={step}>
                  <Icon aria-hidden="true" />
                  <span>{step}</span>
                </li>
              );
            })}
          </ul>
        </div>
      </section>

      <section className="login-form-wrap">
        <AuthForms
          productName={brand.product}
          programmeName={brand.programme}
          defaultEmail={invitedEmail}
        />
      </section>
    </div>
  );
}
