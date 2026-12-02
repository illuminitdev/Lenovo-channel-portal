import { apiGet } from '@/lib/api';
import { decideBenefit, decidePoints, progressBenefit, progressPoints } from '@/lib/actions';
import { dateLabel } from '@/lib/format';
import { requireUser } from '@/lib/session';
import type { BenefitsData, ReviewQueue } from '@/lib/types';
import { Badge, Crumbs, PageHead } from '@/components/ui';
import { ActionForm, Submit } from '@/components/forms';
import { ModalTrigger } from '@/components/Modal';
import { DecisionForm } from '@/components/DecisionForm';

export const metadata = { title: 'Administration' };

interface RedemptionRow {
  id: number;
  partner: string;
  points: number;
  reason: string;
  status: string;
  decisionNote: string | null;
  scheduledDate: string | null;
  meetingLink: string | null;
  completedAt: string | null;
  createdAt: string;
}

/** Reviewer decisions on partner benefit and points requests. */
export default async function AdministrationPage() {
  const user = await requireUser('REVIEWER');
  const [q, benefits, rewards] = await Promise.all([
    apiGet<ReviewQueue>('/reviews/queue'),
    apiGet<BenefitsData>('/benefits'),
    apiGet<{ redemptions?: RedemptionRow[] }>('/rewards'),
  ]);
  const decided = benefits.requests.filter((r) => r.status !== 'Pending');
  const redemptions = rewards.redemptions ?? [];

  return (
    <>
      <Crumbs items={['Administration']} />
      <PageHead role={user.role} title="Programme administration" sub="Decide benefit and reward requests across the partner network." />
      <div className="grid even">
        <section className="panel flush">
          <div className="panelhead">
            <h2>Benefit requests</h2>
            <span className="count">{q.benefits.length}</span>
          </div>
          {q.benefits.map((b) => (
            <details className="decide" key={b.id}>
              <summary>
                <strong>
                  {b.benefit} · {b.partner}
                </strong>
                <small>
                  {b.note} · {dateLabel(b.createdAt)}
                </small>
              </summary>
              <ActionForm action={decideBenefit.bind(null, b.id)}>
                <div className="fields">
                  <div className="field">
                    <label htmlFor={`b-date-${b.id}`}>Scheduled date (optional)</label>
                    <input id={`b-date-${b.id}`} name="scheduledDate" type="date" />
                  </div>
                  <div className="field">
                    <label htmlFor={`b-link-${b.id}`}>Meeting / review link (optional)</label>
                    <input id={`b-link-${b.id}`} name="meetingLink" type="url" placeholder="https://teams.microsoft.com/..." />
                  </div>
                </div>
                <div className="field">
                  <label htmlFor={`b-note-${b.id}`}>Decision note (required if rejecting)</label>
                  <textarea id={`b-note-${b.id}`} name="note" maxLength={500} />
                </div>
                <div className="actions">
                  <Submit value="Approved">Approve</Submit>
                  <Submit value="Rejected" secondary>
                    Reject
                  </Submit>
                </div>
              </ActionForm>
            </details>
          ))}
          {!q.benefits.length && <p className="muted pad">No pending benefit requests.</p>}
        </section>
        <section className="panel flush">
          <div className="panelhead">
            <h2>Points requests</h2>
            <span className="count">{q.points.length}</span>
          </div>
          {q.points.map((p) => (
            <details className="decide" key={p.id}>
              <summary>
                <strong>
                  {p.kind === 'earn' ? 'Earn' : 'Redeem'} {Math.abs(p.points)} pts · {p.partner}
                </strong>
                <small>
                  {p.reason}
                  {p.evidence ? ` · ${p.evidence}` : ''}
                </small>
              </summary>
              {p.proofFileName && (
                <p className="small" style={{ margin: '0 0 12px' }}>
                  <a href={`/download/rewards/entries/${p.id}/proof`}>Download proof: {p.proofFileName} →</a>
                </p>
              )}
              {p.kind === 'redeem' ? (
                <ActionForm action={decidePoints.bind(null, p.id)}>
                  <div className="fields">
                    <div className="field">
                      <label htmlFor={`pt-date-${p.id}`}>Scheduled date (optional)</label>
                      <input id={`pt-date-${p.id}`} name="scheduledDate" type="date" />
                    </div>
                    <div className="field">
                      <label htmlFor={`pt-link-${p.id}`}>Meeting / delivery link (optional)</label>
                      <input id={`pt-link-${p.id}`} name="meetingLink" type="url" placeholder="https://teams.microsoft.com/..." />
                    </div>
                  </div>
                  <div className="field">
                    <label htmlFor={`pt-note-${p.id}`}>Decision note (required if rejecting)</label>
                    <textarea id={`pt-note-${p.id}`} name="note" maxLength={500} />
                  </div>
                  <div className="actions">
                    <Submit value="Approved">Approve</Submit>
                    <Submit value="Rejected" secondary>
                      Reject
                    </Submit>
                  </div>
                </ActionForm>
              ) : (
                <DecisionForm action={decidePoints.bind(null, p.id)} options={['Approved', 'Rejected']} />
              )}
            </details>
          ))}
          {!q.points.length && <p className="muted pad">No pending points requests.</p>}
        </section>
      </div>
      <section className="panel flush">
        <div className="panelhead">
          <h2>Decided benefit requests</h2>
        </div>
        <div className="tablewrap">
          <table>
            <thead>
              <tr>
                <th>Benefit</th>
                <th>Partner</th>
                <th>Status</th>
                <th>Schedule &amp; link</th>
                <th>Note</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {decided.map((r) => (
                <tr key={r.id}>
                  <td>
                    {r.benefit}
                    <small>{r.quarter}</small>
                  </td>
                  <td>{r.partner}</td>
                  <td>
                    <Badge>{r.status}</Badge>
                  </td>
                  <td>
                    {r.scheduledDate || r.meetingLink ? (
                      <div>
                        {r.scheduledDate && <strong>{dateLabel(r.scheduledDate)}</strong>}
                        {r.meetingLink && (
                          <small>
                            <a href={r.meetingLink} target="_blank" rel="noreferrer">
                              Meeting / review link →
                            </a>
                          </small>
                        )}
                      </div>
                    ) : (
                      '—'
                    )}
                  </td>
                  <td>{r.decisionNote ?? '—'}</td>
                  <td>
                    {['Approved', 'Scheduled'].includes(r.status) && (
                      <ModalTrigger
                        label="Manage →"
                        title={`${r.benefit} · ${r.partner}`}
                        sub="Set or update the scheduled date and meeting link, or mark this benefit as completed."
                      >
                        <ActionForm action={progressBenefit.bind(null, r.id)}>
                          <div className="fields">
                            <div className="field">
                              <label htmlFor={`p-date-${r.id}`}>Scheduled date</label>
                              <input id={`p-date-${r.id}`} name="scheduledDate" type="date" defaultValue={r.scheduledDate ?? ''} />
                            </div>
                            <div className="field">
                              <label htmlFor={`p-link-${r.id}`}>Meeting / review link</label>
                              <input
                                id={`p-link-${r.id}`}
                                name="meetingLink"
                                type="url"
                                placeholder="https://teams.microsoft.com/..."
                                defaultValue={r.meetingLink ?? ''}
                              />
                            </div>
                          </div>
                          <div className="field">
                            <label htmlFor={`p-note-${r.id}`}>Notes</label>
                            <textarea id={`p-note-${r.id}`} name="note" maxLength={500} defaultValue={r.decisionNote ?? ''} />
                          </div>
                          <div className="actions">
                            <Submit value="Scheduled" secondary>
                              Save schedule
                            </Submit>
                            <Submit value="Completed">Mark completed</Submit>
                          </div>
                        </ActionForm>
                      </ModalTrigger>
                    )}
                  </td>
                </tr>
              ))}
              {!decided.length && (
                <tr>
                  <td colSpan={6} className="muted">
                    Nothing decided yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
      <section className="panel flush">
        <div className="panelhead">
          <h2>Decided reward redemptions</h2>
        </div>
        <div className="tablewrap">
          <table>
            <thead>
              <tr>
                <th>Reward</th>
                <th>Partner</th>
                <th>Points</th>
                <th>Status</th>
                <th>Schedule &amp; link</th>
                <th>Note</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {redemptions.map((r) => (
                <tr key={r.id}>
                  <td>{r.reason}</td>
                  <td>{r.partner}</td>
                  <td>{Math.abs(r.points)} pts</td>
                  <td>
                    <Badge>{r.status}</Badge>
                  </td>
                  <td>
                    {r.scheduledDate || r.meetingLink ? (
                      <div>
                        {r.scheduledDate && <strong>{dateLabel(r.scheduledDate)}</strong>}
                        {r.meetingLink && (
                          <small>
                            <a href={r.meetingLink} target="_blank" rel="noreferrer">
                              Meeting / delivery link →
                            </a>
                          </small>
                        )}
                      </div>
                    ) : (
                      '—'
                    )}
                  </td>
                  <td>{r.decisionNote ?? '—'}</td>
                  <td>
                    {['Approved', 'Scheduled'].includes(r.status) && (
                      <ModalTrigger
                        label="Manage →"
                        title={`${r.reason} · ${r.partner}`}
                        sub="Set or update the scheduled date and meeting link, or mark this reward as completed."
                      >
                        <ActionForm action={progressPoints.bind(null, r.id)}>
                          <div className="fields">
                            <div className="field">
                              <label htmlFor={`rp-date-${r.id}`}>Scheduled date</label>
                              <input id={`rp-date-${r.id}`} name="scheduledDate" type="date" defaultValue={r.scheduledDate ?? ''} />
                            </div>
                            <div className="field">
                              <label htmlFor={`rp-link-${r.id}`}>Meeting / delivery link</label>
                              <input
                                id={`rp-link-${r.id}`}
                                name="meetingLink"
                                type="url"
                                placeholder="https://teams.microsoft.com/..."
                                defaultValue={r.meetingLink ?? ''}
                              />
                            </div>
                          </div>
                          <div className="field">
                            <label htmlFor={`rp-note-${r.id}`}>Notes</label>
                            <textarea id={`rp-note-${r.id}`} name="note" maxLength={500} defaultValue={r.decisionNote ?? ''} />
                          </div>
                          <div className="actions">
                            <Submit value="Scheduled" secondary>
                              Save schedule
                            </Submit>
                            <Submit value="Completed">Mark completed</Submit>
                          </div>
                        </ActionForm>
                      </ModalTrigger>
                    )}
                  </td>
                </tr>
              ))}
              {!redemptions.length && (
                <tr>
                  <td colSpan={7} className="muted">
                    No reward redemptions decided yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
