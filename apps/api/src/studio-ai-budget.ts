import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";

const dayMs = 24 * 60 * 60 * 1000;
const leaseMs = 30_000;

export type StudioAiLimits = {
  dailyAttempts: number;
  accountDailyAttempts: number;
  concurrentAttempts: number;
  adminAccountDailyAttempts?: number;
};

export type StudioAiAttemptMeta = {
  outcome?: string;
  promptTokens?: number;
  completionTokens?: number;
};

export type StudioAiReserveOptions = {
  elevated?: boolean;
};

export type StudioAiBudgetSummary = {
  dailyUsed: number;
  dailyLimit: number;
  dailyRemaining: number;
  accountUsed: number;
  accountLimit: number;
  accountRemaining: number;
  active: number;
  concurrentLimit: number;
  resetsAtUtc: string;
  isElevatedTier: boolean;
  tokensToday: {
    prompt: number;
    completion: number;
    total: number;
  };
};

export type StudioAiAggregateSummary = {
  dailyUsed: number;
  dailyLimit: number;
  dailyRemaining: number;
  active: number;
  concurrentLimit: number;
  resetsAtUtc: string;
  tokensToday: {
    prompt: number;
    completion: number;
    total: number;
  };
};

export const defaultStudioAiLimits: StudioAiLimits = {
  dailyAttempts: 64,
  accountDailyAttempts: 16,
  concurrentAttempts: 4,
};

type RequiredLimitKey = "dailyAttempts" | "accountDailyAttempts" | "concurrentAttempts";
const settings: Record<RequiredLimitKey, [string, number]> = {
  dailyAttempts: ["STUDIO_AI_DAILY_ATTEMPTS", 10_000],
  accountDailyAttempts: ["STUDIO_AI_ACCOUNT_DAILY_ATTEMPTS", 10_000],
  concurrentAttempts: ["STUDIO_AI_CONCURRENT_ATTEMPTS", 32],
};

export const studioAiBudgetSettings = Object.values(settings).map(([key]) => key);
export const studioAiOptionalBudgetSettings = ["STUDIO_AI_ADMIN_DAILY_ATTEMPTS"] as const;

function parsePositiveIntSetting(env: NodeJS.ProcessEnv, key: string, max: number): number | undefined {
  const raw = env[key]?.trim();
  if (!raw) return undefined;
  const value = Number(raw);
  if (!/^\d+$/.test(raw) || !Number.isSafeInteger(value) || value < 1 || value > max) {
    throw new Error("Invalid runtime configuration: " + key);
  }
  return value;
}

export function studioAiLimitsFromEnv(env: NodeJS.ProcessEnv): StudioAiLimits {
  const limits: StudioAiLimits = { ...defaultStudioAiLimits };
  for (const limit of Object.keys(settings) as RequiredLimitKey[]) {
    const [key, max] = settings[limit];
    const parsed = parsePositiveIntSetting(env, key, max);
    if (parsed !== undefined) limits[limit] = parsed;
  }
  const adminLimit = parsePositiveIntSetting(env, "STUDIO_AI_ADMIN_DAILY_ATTEMPTS", 10_000);
  if (adminLimit !== undefined) limits.adminAccountDailyAttempts = adminLimit;
  return limits;
}

function accountDigest(account: string): string {
  return createHash("sha256").update("studio-ai-budget\0" + account).digest("hex");
}

function effectiveAccountLimit(limits: StudioAiLimits, elevated?: boolean): { limit: number; isElevatedTier: boolean } {
  if (elevated && typeof limits.adminAccountDailyAttempts === "number" && limits.adminAccountDailyAttempts > limits.accountDailyAttempts) {
    return { limit: limits.adminAccountDailyAttempts, isElevatedTier: true };
  }
  return { limit: limits.accountDailyAttempts, isElevatedTier: false };
}

function clampToken(value: number | undefined): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.floor(value) : null;
}

export function createStudioAiBudget(db: DatabaseSync = new DatabaseSync(":memory:")) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS studio_ai_attempts (
      id INTEGER PRIMARY KEY,
      account_key TEXT NOT NULL,
      started_at INTEGER NOT NULL,
      lease_until INTEGER NOT NULL,
      prompt_tokens INTEGER,
      completion_tokens INTEGER,
      outcome TEXT
    );
    CREATE INDEX IF NOT EXISTS studio_ai_attempts_started ON studio_ai_attempts(started_at);
  `);
  // Safe additive migration for existing SQLite databases created before token telemetry.
  const cols = new Set(
    (db.prepare("PRAGMA table_info(studio_ai_attempts)").all() as Array<{ name: string }>).map((row) => row.name),
  );
  if (!cols.has("prompt_tokens")) db.exec("ALTER TABLE studio_ai_attempts ADD COLUMN prompt_tokens INTEGER");
  if (!cols.has("completion_tokens")) db.exec("ALTER TABLE studio_ai_attempts ADD COLUMN completion_tokens INTEGER");
  if (!cols.has("outcome")) db.exec("ALTER TABLE studio_ai_attempts ADD COLUMN outcome TEXT");

  const prune = db.prepare("DELETE FROM studio_ai_attempts WHERE started_at < ? AND lease_until <= ?");
  const usage = db.prepare(`SELECT
      count(*) FILTER (WHERE started_at >= ?) AS daily,
      count(*) FILTER (WHERE started_at >= ? AND account_key = ?) AS accountDaily,
      count(*) FILTER (WHERE lease_until > ?) AS active,
      count(*) FILTER (WHERE lease_until > ? AND account_key = ?) AS accountActive,
      coalesce(sum(prompt_tokens) FILTER (WHERE started_at >= ?), 0) AS promptTokens,
      coalesce(sum(completion_tokens) FILTER (WHERE started_at >= ?), 0) AS completionTokens,
      coalesce(sum(prompt_tokens) FILTER (WHERE started_at >= ? AND account_key = ?), 0) AS accountPromptTokens,
      coalesce(sum(completion_tokens) FILTER (WHERE started_at >= ? AND account_key = ?), 0) AS accountCompletionTokens
    FROM studio_ai_attempts`);
  const insert = db.prepare("INSERT INTO studio_ai_attempts (account_key, started_at, lease_until) VALUES (?, ?, ?)");
  const finish = db.prepare(
    "UPDATE studio_ai_attempts SET lease_until = 0, prompt_tokens = ?, completion_tokens = ?, outcome = ? WHERE id = ? AND lease_until = ?",
  );

  function reserve(account: string, now: number, limits: StudioAiLimits, options?: StudioAiReserveOptions) {
    const accountKey = accountDigest(account);
    const startOfDay = Math.floor(now / dayMs) * dayMs;
    const leaseUntil = now + leaseMs;
    const { limit: accountLimit } = effectiveAccountLimit(limits, options?.elevated);
    try {
      db.exec("BEGIN IMMEDIATE");
      try {
        prune.run(startOfDay, now);
        const totals = usage.get(
          startOfDay, startOfDay, accountKey, now, now, accountKey,
          startOfDay, startOfDay, startOfDay, accountKey, startOfDay, accountKey,
        ) as {
          daily: number; accountDaily: number; active: number; accountActive: number;
        };
        if (totals.daily >= limits.dailyAttempts || totals.accountDaily >= accountLimit) {
          db.exec("COMMIT");
          return { ok: false, reason: "quota" } as const;
        }
        if (totals.active >= limits.concurrentAttempts || totals.accountActive >= 1) {
          db.exec("COMMIT");
          return { ok: false, reason: "busy" } as const;
        }
        const { lastInsertRowid } = insert.run(accountKey, now, leaseUntil);
        db.exec("COMMIT");
        return {
          ok: true,
          finish: (meta?: StudioAiAttemptMeta) => {
            const safeOutcome = typeof meta?.outcome === "string" ? meta.outcome.slice(0, 32) : null;
            finish.run(clampToken(meta?.promptTokens), clampToken(meta?.completionTokens), safeOutcome, lastInsertRowid, leaseUntil);
          },
        } as const;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    } catch {
      // Failure to confirm the reservation must never allow a billable call.
      return { ok: false, reason: "budget-unavailable" } as const;
    }
  }

  function summary(
    account: string,
    now: number,
    limits: StudioAiLimits,
    options?: StudioAiReserveOptions,
  ): StudioAiBudgetSummary | undefined {
    const accountKey = accountDigest(account);
    const startOfDay = Math.floor(now / dayMs) * dayMs;
    const resetsAtUtc = new Date(startOfDay + dayMs).toISOString();
    const { limit: accountLimit, isElevatedTier } = effectiveAccountLimit(limits, options?.elevated);
    try {
      const totals = usage.get(
        startOfDay, startOfDay, accountKey, now, now, accountKey,
        startOfDay, startOfDay, startOfDay, accountKey, startOfDay, accountKey,
      ) as {
        daily: number; accountDaily: number; active: number; accountActive: number;
        accountPromptTokens: number; accountCompletionTokens: number;
      };
      const prompt = Number(totals.accountPromptTokens ?? 0);
      const completion = Number(totals.accountCompletionTokens ?? 0);
      return {
        dailyUsed: totals.daily,
        dailyLimit: limits.dailyAttempts,
        dailyRemaining: Math.max(0, limits.dailyAttempts - totals.daily),
        accountUsed: totals.accountDaily,
        accountLimit,
        accountRemaining: Math.max(0, Math.min(accountLimit - totals.accountDaily, limits.dailyAttempts - totals.daily)),
        active: totals.active,
        concurrentLimit: limits.concurrentAttempts,
        resetsAtUtc,
        isElevatedTier,
        tokensToday: { prompt, completion, total: prompt + completion },
      };
    } catch {
      return undefined;
    }
  }

  function aggregate(now: number, limits: StudioAiLimits): StudioAiAggregateSummary | undefined {
    const startOfDay = Math.floor(now / dayMs) * dayMs;
    const resetsAtUtc = new Date(startOfDay + dayMs).toISOString();
    try {
      const totals = usage.get(
        startOfDay, startOfDay, "", now, now, "",
        startOfDay, startOfDay, startOfDay, "", startOfDay, "",
      ) as {
        daily: number; active: number; promptTokens: number; completionTokens: number;
      };
      const prompt = Number(totals.promptTokens ?? 0);
      const completion = Number(totals.completionTokens ?? 0);
      return {
        dailyUsed: totals.daily,
        dailyLimit: limits.dailyAttempts,
        dailyRemaining: Math.max(0, limits.dailyAttempts - totals.daily),
        active: totals.active,
        concurrentLimit: limits.concurrentAttempts,
        resetsAtUtc,
        tokensToday: { prompt, completion, total: prompt + completion },
      };
    } catch {
      return undefined;
    }
  }

  return { reserve, summary, aggregate };
}
