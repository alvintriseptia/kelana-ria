import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";

const dayMs = 24 * 60 * 60 * 1000;
const leaseMs = 30_000;

export type StudioAiLimits = {
  dailyAttempts: number;
  accountDailyAttempts: number;
  concurrentAttempts: number;
};

export const defaultStudioAiLimits: StudioAiLimits = {
  dailyAttempts: 64,
  accountDailyAttempts: 16,
  concurrentAttempts: 4,
};

const settings: Record<keyof StudioAiLimits, [string, number]> = {
  dailyAttempts: ["STUDIO_AI_DAILY_ATTEMPTS", 10_000],
  accountDailyAttempts: ["STUDIO_AI_ACCOUNT_DAILY_ATTEMPTS", 10_000],
  concurrentAttempts: ["STUDIO_AI_CONCURRENT_ATTEMPTS", 32],
};

export const studioAiBudgetSettings = Object.values(settings).map(([key]) => key);

export function studioAiLimitsFromEnv(env: NodeJS.ProcessEnv): StudioAiLimits {
  const limits = { ...defaultStudioAiLimits };
  for (const limit of Object.keys(settings) as (keyof StudioAiLimits)[]) {
    const [key, max] = settings[limit];
    const raw = env[key]?.trim();
    if (!raw) continue;
    const value = Number(raw);
    if (!/^\d+$/.test(raw) || !Number.isSafeInteger(value) || value < 1 || value > max) {
      throw new Error("Invalid runtime configuration: " + key);
    }
    limits[limit] = value;
  }
  return limits;
}

export function createStudioAiBudget(db: DatabaseSync = new DatabaseSync(":memory:")) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS studio_ai_attempts (
      id INTEGER PRIMARY KEY,
      account_key TEXT NOT NULL,
      started_at INTEGER NOT NULL,
      lease_until INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS studio_ai_attempts_started ON studio_ai_attempts(started_at);
  `);
  const prune = db.prepare("DELETE FROM studio_ai_attempts WHERE started_at < ? AND lease_until <= ?");
  const usage = db.prepare(`SELECT
      count(*) FILTER (WHERE started_at >= ?) AS daily,
      count(*) FILTER (WHERE started_at >= ? AND account_key = ?) AS accountDaily,
      count(*) FILTER (WHERE lease_until > ?) AS active,
      count(*) FILTER (WHERE lease_until > ? AND account_key = ?) AS accountActive
    FROM studio_ai_attempts`);
  const insert = db.prepare("INSERT INTO studio_ai_attempts (account_key, started_at, lease_until) VALUES (?, ?, ?)");
  const finish = db.prepare("UPDATE studio_ai_attempts SET lease_until = 0 WHERE id = ? AND lease_until = ?");

  function reserve(account: string, now: number, limits: StudioAiLimits) {
    const accountKey = createHash("sha256").update("studio-ai-budget\0" + account).digest("hex");
    const startOfDay = Math.floor(now / dayMs) * dayMs;
    const leaseUntil = now + leaseMs;
    try {
      db.exec("BEGIN IMMEDIATE");
      try {
        prune.run(startOfDay, now);
        const totals = usage.get(startOfDay, startOfDay, accountKey, now, now, accountKey) as {
          daily: number; accountDaily: number; active: number; accountActive: number;
        };
        if (totals.daily >= limits.dailyAttempts || totals.accountDaily >= limits.accountDailyAttempts) {
          db.exec("COMMIT");
          return { ok: false, reason: "quota" } as const;
        }
        if (totals.active >= limits.concurrentAttempts || totals.accountActive >= 1) {
          db.exec("COMMIT");
          return { ok: false, reason: "busy" } as const;
        }
        const { lastInsertRowid } = insert.run(accountKey, now, leaseUntil);
        db.exec("COMMIT");
        return { ok: true, finish: () => { finish.run(lastInsertRowid, leaseUntil); } } as const;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    } catch {
      // Failure to confirm the reservation must never allow a billable call.
      return { ok: false, reason: "budget-unavailable" } as const;
    }
  }

  return { reserve };
}
