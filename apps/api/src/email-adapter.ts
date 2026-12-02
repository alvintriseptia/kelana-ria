import { isObject, readBoundedJsonResponse } from "./http.js";

export type EmailOtpProviderMode = "http-transactional" | "recorded-sandbox" | "unconfigured";

export type RedactedEmailOtpEvent = {
  mode: EmailOtpProviderMode;
  status: "sent" | "failed";
  outcome: "accepted" | "http-error" | "invalid-response" | "network-error" | "timeout" | "unconfigured";
  httpStatus: number | null;
  durationMs: number;
  redacted: true;
  at: number;
};

export type SendEmailOtpInput = {
  toEmail: string;
  code: string;
  challengeId: string;
  expiresInMinutes: number;
  at: number;
};

export interface EmailOtpAdapter {
  readonly mode: EmailOtpProviderMode;
  readonly events: readonly RedactedEmailOtpEvent[];
  sendOtp(input: SendEmailOtpInput): Promise<{ ok: true } | { ok: false; error: string }>;
}

export interface RecordedEmailOtpAdapter extends EmailOtpAdapter {
  readonly mode: "recorded-sandbox";
  lastCodeFor(email: string): string | undefined;
  sentCount(): number;
  setFailNext(fail: boolean): void;
  clear(): void;
}

const emailDeadlineMs = 5_000;
const emailResponseBytes = 16 * 1024;

function recordEvent(events: RedactedEmailOtpEvent[], event: RedactedEmailOtpEvent) {
  if (events.length >= 128) events.shift();
  events.push(event);
}

export function createHttpEmailOtpAdapter({
  apiKey,
  fromEmail,
  apiBaseUrl = "https://api.resend.com",
  fetchImpl = fetch,
  timeoutMs = emailDeadlineMs,
}: {
  apiKey: string;
  fromEmail: string;
  apiBaseUrl?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}): EmailOtpAdapter {
  const events: RedactedEmailOtpEvent[] = [];
  const baseUrl = apiBaseUrl.replace(/\/+$/, "");

  return {
    mode: "http-transactional",
    events,
    async sendOtp(input: SendEmailOtpInput): Promise<{ ok: true } | { ok: false; error: string }> {
      const text = [
        `Kode masuk Kelana Ria kamu: ${input.code}`,
        "",
        `Kode ini berlaku selama ${input.expiresInMinutes} menit dan hanya dapat digunakan satu kali.`,
        "Jangan bagikan kode ini kepada siapa pun.",
      ].join("\n");
      const html = `<div style="font-family:system-ui,-apple-system,sans-serif;max-width:420px;margin:0 auto;padding:24px;color:#111827">
        <p style="font-size:14px;color:#4b5563;margin:0 0 8px">Kelana Ria</p>
        <h1 style="font-size:20px;margin:0 0 16px">Kode Masuk 6 Digit</h1>
        <p style="font-size:32px;font-weight:800;letter-spacing:0.25em;background:#f3f4f6;padding:14px 18px;border-radius:12px;text-align:center;margin:0 0 16px">${input.code}</p>
        <p style="font-size:14px;color:#374151;margin:0">Berlaku ${input.expiresInMinutes} menit, sekali pakai. Jangan bagikan kode ini kepada siapa pun.</p>
      </div>`;

      const started = performance.now();
      const controller = new AbortController();
      let timer: ReturnType<typeof setTimeout> | undefined;
      const timeout = new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          controller.abort();
          reject(new Error("Email provider deadline"));
        }, Math.max(1, Math.min(emailDeadlineMs, timeoutMs)));
      });
      let httpStatus: number | null = null;
      let outcome: RedactedEmailOtpEvent["outcome"] = "network-error";
      try {
        const res = await Promise.race([fetchImpl(`${baseUrl}/emails`, {
          method: "POST",
          redirect: "error",
          signal: controller.signal,
          headers: {
            Authorization: `Bearer ${apiKey}`,
            "Content-Type": "application/json",
            "Idempotency-Key": input.challengeId,
          },
          body: JSON.stringify({
            from: fromEmail,
            to: [input.toEmail],
            subject: "Kode Masuk Kelana Ria",
            text,
            html,
          }),
        }), timeout]);
        httpStatus = res.status;
        if (!res.ok) {
          outcome = "http-error";
          void res.body?.cancel().catch(() => {});
        } else {
          const receipt = await Promise.race([readBoundedJsonResponse(res, controller.signal, emailResponseBytes), timeout]);
          outcome = isObject(receipt) && typeof receipt.id === "string" && receipt.id.trim().length > 0 && receipt.id.length <= 128
            ? "accepted" : "invalid-response";
        }
      } catch (error) {
        if (controller.signal.aborted) outcome = "timeout";
        else if (httpStatus !== null && error instanceof SyntaxError) outcome = "invalid-response";
      } finally {
        clearTimeout(timer);
        controller.abort();
        recordEvent(events, {
          mode: "http-transactional", status: outcome === "accepted" ? "sent" : "failed", outcome,
          httpStatus, durationMs: Math.round(performance.now() - started), redacted: true, at: input.at,
        });
      }
      return outcome === "accepted" ? { ok: true } : { ok: false, error: "email-delivery-failed" };
    },
  };
}

export function createRecordedEmailOtpAdapter(): RecordedEmailOtpAdapter {
  const events: RedactedEmailOtpEvent[] = [];
  const latestByEmail = new Map<string, string>();
  let totalSent = 0;
  let shouldFail = false;

  return {
    mode: "recorded-sandbox",
    events,
    async sendOtp(input: SendEmailOtpInput): Promise<{ ok: true } | { ok: false; error: string }> {
      if (shouldFail) {
        shouldFail = false;
        recordEvent(events, {
          mode: "recorded-sandbox",
          status: "failed",
          outcome: "http-error",
          httpStatus: 503,
          durationMs: 0,
          redacted: true,
          at: input.at,
        });
        return { ok: false, error: "email-delivery-failed" };
      }
      latestByEmail.set(input.toEmail.trim().toLowerCase(), input.code);
      totalSent += 1;
      recordEvent(events, {
        mode: "recorded-sandbox",
        status: "sent",
        outcome: "accepted",
        httpStatus: 200,
        durationMs: 0,
        redacted: true,
        at: input.at,
      });
      return { ok: true };
    },
    lastCodeFor(email: string) {
      return latestByEmail.get(email.trim().toLowerCase());
    },
    sentCount() {
      return totalSent;
    },
    setFailNext(fail: boolean) {
      shouldFail = fail;
    },
    clear() {
      latestByEmail.clear();
      events.length = 0;
      totalSent = 0;
      shouldFail = false;
    },
  };
}

export function createUnconfiguredEmailOtpAdapter(): EmailOtpAdapter {
  const events: RedactedEmailOtpEvent[] = [];
  return {
    mode: "unconfigured",
    events,
    async sendOtp(input: SendEmailOtpInput): Promise<{ ok: true } | { ok: false; error: string }> {
      recordEvent(events, {
        mode: "unconfigured",
        status: "failed",
        outcome: "unconfigured",
        httpStatus: null,
        durationMs: 0,
        redacted: true,
        at: input.at,
      });
      return { ok: false, error: "email-delivery-failed" };
    },
  };
}

export function createEmailOtpAdapterFromEnv(
  env: NodeJS.ProcessEnv = process.env,
  options?: { allowSandboxFallback?: boolean },
): EmailOtpAdapter {
  const apiKey = env.EMAIL_API_KEY?.trim();
  const fromEmail = env.EMAIL_FROM?.trim();
  const apiBaseUrl = env.EMAIL_API_BASE_URL?.trim();
  if (apiKey && fromEmail) {
    return createHttpEmailOtpAdapter({
      apiKey,
      fromEmail,
      ...(apiBaseUrl ? { apiBaseUrl } : {}),
    });
  }
  if (options?.allowSandboxFallback) {
    return createRecordedEmailOtpAdapter();
  }
  return createUnconfiguredEmailOtpAdapter();
}
