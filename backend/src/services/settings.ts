import { db } from '../db';

/**
 * Programme settings the platform admin can change.
 * Cached in memory so rules can read them synchronously; reloaded on startup and after each save.
 */
export interface ProgrammeSettings {
  programmeName: string;
  contributionPercent: number; // max share of eligible cost / actual spend the vendor funds
  maxRequestGbp: number; // max per funding request
  defaultAnnualBudget: number; // budget given to new partner organisations
  pointsPerActivity: number; // points for an approved partner activity
  pointsPerApprovedClaim: number; // points awarded when a claim is approved
}

export const DEFAULT_SETTINGS: ProgrammeSettings = {
  programmeName: 'Partner programme',
  contributionPercent: 50,
  maxRequestGbp: 15000,
  defaultAnnualBudget: 25000,
  pointsPerActivity: 250,
  pointsPerApprovedClaim: 250,
};

let cache = new Map<number, ProgrammeSettings>();

export const settings = (tenantId?: number | null): ProgrammeSettings =>
  (tenantId ? cache.get(tenantId) : undefined) ?? { ...DEFAULT_SETTINGS };

export async function loadSettings() {
  const rows = await db.many<{ tenantId: number; key: string; value: string }>('SELECT tenant_id, key, value FROM settings');
  const next = new Map<number, ProgrammeSettings>();
  for (const row of rows) {
    if (!(row.key in DEFAULT_SETTINGS)) continue;
    const current = (next.get(row.tenantId) ?? { ...DEFAULT_SETTINGS }) as unknown as Record<string, unknown>;
    const key = row.key as keyof ProgrammeSettings;
    current[key] = typeof DEFAULT_SETTINGS[key] === 'number' ? Number(row.value) : row.value;
    next.set(row.tenantId, current as unknown as ProgrammeSettings);
  }
  cache = next;
  return cache;
}

export async function saveSettings(values: ProgrammeSettings, tenantId: number) {
  await db.tx(async (tx) => {
    for (const [key, value] of Object.entries(values)) {
      await tx.run(
        `INSERT INTO settings (tenant_id, key, value, updated_at) VALUES ($1, $2, $3, now())
         ON CONFLICT (tenant_id, key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
        [tenantId, key, String(value)],
      );
    }
  });
  await loadSettings();
  return settings(tenantId);
}
