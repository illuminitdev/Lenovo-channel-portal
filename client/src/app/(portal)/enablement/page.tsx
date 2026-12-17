import Link from 'next/link';
import { LuBookOpen, LuCheck, LuCircle, LuClock } from 'react-icons/lu';
import { apiGet } from '@/lib/api';
import { completeModule } from '@/lib/actions';
import { requireUser } from '@/lib/session';
import type { LearningModule } from '@/lib/types';
import { Badge, Crumbs, Note, PageHead, Progress } from '@/components/ui';
import { ActionForm, Submit } from '@/components/forms';

export const metadata = { title: 'Enablement' };

const pad = (n: number) => String(n).padStart(2, '0');

/** Each module is its own view: /enablement?module=3 */
export default async function EnablementPage({ searchParams }: { searchParams: Promise<{ module?: string }> }) {
  const user = await requireUser('PARTNER');
  const modules = await apiGet<LearningModule[]>('/enablement');
  const wanted = Number((await searchParams).module);
  const mod = modules.find((m) => m.id === wanted) ?? modules.find((m) => !m.completed) ?? modules[modules.length - 1];
  const done = modules.filter((m) => m.completed).length;
  const allDone = modules.length > 0 && done === modules.length;
  const remainingMinutes = modules.filter((m) => !m.completed).reduce((sum, m) => sum + m.minutes, 0);
  const nextIncomplete = modules.find((m) => !m.completed && m.id !== mod?.id);

  return (
    <>
      <Crumbs items={['Enablement']} />
      <PageHead
        role={user.role}
        title="Enablement"
        sub="Short, practical guides to help you target the right audience, customise approved kits, and get funding and claims approved smoothly."
        action={<Badge>{allDone ? 'Completed' : 'In progress'}</Badge>}
      />

      <Note>
        <strong>How to use Enablement:</strong> Read each short module, review the launch checklist, and answer the quick check at the bottom.{' '}
        {allDone
          ? 'All modules are complete — you are ready to customise a campaign kit or request funding.'
          : `${modules.length - done} module${modules.length - done === 1 ? '' : 's'} remaining (${remainingMinutes} min total).`}
      </Note>

      <div className="grid">
        {mod ? (
          <section className="panel" key={mod.id}>
            <div className="en-mod-meta">
              <p className="eyebrow">
                Module {pad(mod.order)} / {pad(modules.length)}
              </p>
              <span className="en-time">
                <LuClock aria-hidden />
                {mod.minutes} min
              </span>
            </div>
            <h2>{mod.title}</h2>
            <p className="en-body">{mod.body}</p>

            <h3 className="en-subhead">Before you launch</h3>
            <ul className="en-checks">
              {mod.checks.map((c, i) => (
                <li key={c}>
                  <span className="en-step">{pad(i + 1)}</span>
                  <span>{c}</span>
                </li>
              ))}
            </ul>

            <hr className="rule" />

            {mod.completed ? (
              <div className="en-done-box">
                <div className="en-done-head">
                  <Badge>Completed</Badge>
                  <span className="muted small">You’ve completed this module.</span>
                </div>
                <div className="actions">
                  {nextIncomplete ? (
                    <Link className="btn" href={`/enablement?module=${nextIncomplete.id}`}>
                      Next: {nextIncomplete.title} →
                    </Link>
                  ) : (
                    <>
                      <Link className="btn" href="/library">
                        Browse campaign library →
                      </Link>
                      <Link className="btn secondary" href="/funding/new">
                        Request funding
                      </Link>
                    </>
                  )}
                </div>
              </div>
            ) : (
              <ActionForm action={completeModule.bind(null, mod.id)}>
                <fieldset className="en-quiz">
                  <legend>Quick check: {mod.question}</legend>
                  <div className="en-options">
                    {mod.options.map((o) => (
                      <label className="en-option" key={o.value}>
                        <input type="radio" name="answer" value={o.value} required />
                        <span>{o.label}</span>
                      </label>
                    ))}
                  </div>
                </fieldset>
                <Submit>Check answer &amp; complete →</Submit>
              </ActionForm>
            )}
          </section>
        ) : (
          <section className="panel">
            <div className="readiness-header">
              <span className="readiness-icon">
                <LuBookOpen aria-hidden />
              </span>
              <span className="readiness-kicker">Enablement</span>
            </div>
            <h2>No modules available yet</h2>
            <p className="muted">Check back soon, or browse the campaign library to get started.</p>
            <Link className="btn secondary" href="/library">
              Browse campaign library →
            </Link>
          </section>
        )}

        <section className="panel">
          <div className="panelhead plain">
            <h3>Your learning plan</h3>
            <span className="count">
              {done}/{modules.length}
            </span>
          </div>
          <div className="en-plan-list">
            {modules.map((m) => (
              <Link key={m.id} href={`/enablement?module=${m.id}`} className={`module-link ${m.id === mod?.id ? 'current' : ''}`}>
                <span className={`en-plan-icon ${m.completed ? 'done' : ''}`} aria-hidden>
                  {m.completed ? <LuCheck /> : <LuCircle />}
                </span>
                <span className="en-plan-title">
                  <strong>
                    {pad(m.order)}. {m.title}
                  </strong>
                  <small>
                    {m.minutes} min · {m.completed ? 'Completed' : m.id === mod?.id ? 'In progress' : 'Up next'}
                  </small>
                </span>
              </Link>
            ))}
          </div>
          <div className="en-plan-progress">
            <Progress value={modules.length ? (done / modules.length) * 100 : 0} />
            <p className="muted small">
              {done} of {modules.length} modules completed · {remainingMinutes > 0 ? `${remainingMinutes} min remaining` : 'All done'}
            </p>
          </div>
          <div className="actions">
            <Link className="btn secondary" href="/library">
              Browse campaign library
            </Link>
            <Link className="btn secondary" href="/funding/new">
              Request funding
            </Link>
          </div>
        </section>
      </div>
    </>
  );
}
