import { apiGet } from '@/lib/api';
import { deletePointsEntry, earnPoints, redeemReward, updatePointsEntry } from '@/lib/actions';
import { dateLabel } from '@/lib/format';
import { requireUser } from '@/lib/session';
import { Badge, Crumbs, Metric, PageHead, Progress } from '@/components/ui';
import { ActionForm, Submit } from '@/components/forms';
import { ModalTrigger } from '@/components/Modal';
import { LuPencil } from 'react-icons/lu';
import { RemoveProofButton } from './RemoveProofButton';

export const metadata = { title: 'Rewards' };

interface RewardsData {
  items: { id: number; name: string; cost: number }[];
  pointsPerActivity: number;
  balance: number;
  available: number;
  entries: {
    id: number;
    kind: string;
    points: number;
    reason: string;
    evidence?: string | null;
    status: string;
    decisionNote: string | null;
    scheduledDate: string | null;
    meetingLink: string | null;
    completedAt: string | null;
    proofFileName: string | null;
    createdAt: string;
  }[];
}

export default async function RewardsPage() {
  const user = await requireUser('PARTNER');
  const d = await apiGet<RewardsData>('/rewards');
  const pending = d.entries.filter((e) => e.status === 'Pending').length;

  return (
    <>
      <Crumbs items={['Rewards']} />
      <PageHead role={user.role} title="Rewards" sub="Earn points for approved activity and request programme support." />
      <div className="metrics">
        <Metric label="Points balance" value={d.balance.toLocaleString('en-GB')} note="Approved points" />
        <Metric label="Available to redeem" value={d.available.toLocaleString('en-GB')} note="After pending redemptions" />
        <Metric label="Pending requests" value={pending} note="Awaiting programme approval" />
        <Metric label="Reward rule" value={`${d.pointsPerActivity} pts`} note="Per approved activity" />
      </div>
      <div className="grid even">
        <section className="panel flush">
          <div className="panelhead">
            <h2>Redeem points</h2>
            <span className="muted small">{d.available.toLocaleString('en-GB')} pts available</span>
          </div>
          {d.items.map((r) => {
            const pct = Math.min(100, Math.round((d.available / r.cost) * 100));
            const needed = Math.max(0, r.cost - d.available);
            return (
              <div className="task" key={r.id}>
                <span className="num">☆</span>
                <div>
                  <strong>{r.name}</strong>
                  <p>{r.cost.toLocaleString('en-GB')} points</p>
                  {needed > 0 && (
                    <div style={{ marginTop: '6px', maxWidth: '220px' }}>
                      <Progress value={pct} />
                    </div>
                  )}
                </div>
                {d.available >= r.cost ? (
                  <ActionForm action={redeemReward.bind(null, r.id)} inline>
                    <Submit secondary>Redeem</Submit>
                  </ActionForm>
                ) : (
                  <span className="muted small">Need {needed.toLocaleString('en-GB')} more pts</span>
                )}
              </div>
            );
          })}
        </section>
        <section className="panel">
          <h2>Earn points</h2>
          <p className="muted small">Submit completed enablement or programme activity. The programme team approves points.</p>
          <ActionForm action={earnPoints}>
            <div className="field">
              <label htmlFor="r-activity">Activity</label>
              <input id="r-activity" name="activity" required maxLength={120} placeholder="e.g. Sales team completed campaign essentials" />
            </div>
            <div className="field">
              <label htmlFor="r-evidence">Evidence (or link)</label>
              <textarea id="r-evidence" name="evidence" maxLength={500} placeholder="Describe what you completed or paste a link" />
            </div>
            <div className="field">
              <label htmlFor="r-file">Proof file (optional, max 25 MB)</label>
              <input id="r-file" name="file" type="file" accept="image/*,.pdf,.doc,.docx,.ppt,.pptx,.xlsx,.csv" />
            </div>
            <Submit>Submit for points →</Submit>
          </ActionForm>
        </section>
      </div>
      <section className="panel flush">
        <div className="panelhead">
          <h2>Activity history</h2>
        </div>
        <div className="tablewrap">
          <table>
            <thead>
              <tr>
                <th>Activity</th>
                <th>Date</th>
                <th>Points</th>
                <th>Status</th>
                <th>Schedule &amp; link</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {d.entries.map((e) => (
                <tr key={e.id}>
                  <td>
                    {e.reason}
                    {e.proofFileName && (
                      <small>
                        <a href={`/download/rewards/entries/${e.id}/proof`}>Proof: {e.proofFileName} →</a>
                      </small>
                    )}
                    {e.decisionNote && <small>{e.decisionNote}</small>}
                  </td>
                  <td>{dateLabel(e.createdAt)}</td>
                  <td style={{ fontWeight: 600, color: e.points > 0 ? '#146c38' : 'var(--ink)' }}>
                    {e.points > 0 ? `+${e.points}` : e.points} pts
                  </td>
                  <td>
                    <Badge>{e.status}</Badge>
                  </td>
                  <td>
                    {e.scheduledDate || e.meetingLink ? (
                      <div>
                        {e.scheduledDate && <strong>{dateLabel(e.scheduledDate)}</strong>}
                        {e.meetingLink && (
                          <small>
                            <a href={e.meetingLink} target="_blank" rel="noreferrer">
                              Join / view link →
                            </a>
                          </small>
                        )}
                      </div>
                    ) : e.completedAt ? (
                      <span className="muted">Completed {dateLabel(e.completedAt)}</span>
                    ) : (
                      '—'
                    )}
                  </td>
                  <td>
                    {e.status === 'Pending' && e.points > 0 && (
                      <ModalTrigger
                        label={<LuPencil size={15} aria-label="Edit submission" />}
                        title="Edit points submission"
                        sub={e.reason}
                        className="textbutton"
                      >
                        <ActionForm action={updatePointsEntry.bind(null, e.id)}>
                          <div className="field">
                            <label htmlFor={`ep-act-${e.id}`}>Activity</label>
                            <input id={`ep-act-${e.id}`} name="activity" required maxLength={140} defaultValue={e.reason} />
                          </div>
                          <div className="field">
                            <label htmlFor={`ep-ev-${e.id}`}>Evidence (or link)</label>
                            <textarea id={`ep-ev-${e.id}`} name="evidence" maxLength={500} defaultValue={e.evidence ?? ''} />
                          </div>
                          <div className="field">
                            <label htmlFor={`ep-file-${e.id}`}>
                              {e.proofFileName ? 'Proof file (optional, max 25 MB)' : 'Proof file (optional, max 25 MB)'}
                            </label>
                            {e.proofFileName && (
                              <div
                                style={{
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'space-between',
                                  gap: 10,
                                  padding: '8px 12px',
                                  marginBottom: 8,
                                  borderRadius: 'var(--radius)',
                                  border: '1px solid var(--line)',
                                  background: 'var(--surface-alt)',
                                }}
                              >
                                <a className="small" href={`/download/rewards/entries/${e.id}/proof`}>
                                  {e.proofFileName}
                                </a>
                                <RemoveProofButton entryId={e.id} />
                              </div>
                            )}
                            <input
                              id={`ep-file-${e.id}`}
                              name="file"
                              type="file"
                              accept="image/*,.pdf,.doc,.docx,.ppt,.pptx,.xlsx,.csv"
                            />
                          </div>
                          <Submit>Save changes →</Submit>
                        </ActionForm>
                        <div style={{ marginTop: 12, paddingTop: 12, borderTop: '1px solid var(--line)' }}>
                          <ActionForm action={deletePointsEntry.bind(null, e.id)} confirm="Delete this pending points submission?">
                            <Submit danger>Delete submission</Submit>
                          </ActionForm>
                        </div>
                      </ModalTrigger>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
