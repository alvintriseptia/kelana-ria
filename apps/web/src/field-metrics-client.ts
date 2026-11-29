import type { FieldTechnicalError } from "@kelana-ria/contracts";
import { LocationError } from "./device-location";

export function reportFieldDeviceError(
  payload: { metricsVersion?: 1; room: { code: string } } | null,
  input: unknown,
  code: string,
  signal: AbortSignal,
) {
  if (payload?.metricsVersion !== 1 || signal.aborted || typeof crypto.randomUUID !== "function") return;
  const error: FieldTechnicalError | undefined = input instanceof LocationError
    ? input.code === "gps-unsupported" ? "gps-unavailable" : input.code
    : input instanceof Error && (code === "network-error" || code === "request-timeout") ? "connection" : undefined;
  if (!error) return;
  void fetch("/api/rulebooks/field-tests", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ type: "record-error", roomCode: payload.room.code, actionId: crypto.randomUUID(), error }),
    signal,
  }).catch(() => {});
}
