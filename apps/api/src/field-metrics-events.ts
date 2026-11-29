import { createHash } from "node:crypto";
import type {
  FieldCheckInKind, FieldMetricEventV1, FieldTechnicalError, FieldTerminalOutcome,
} from "@kelana-ria/contracts";
import type { createFieldMetricsStore } from "./field-metrics-store.js";
import type { LiveClaimSession, LiveSession } from "./rulebook-session-codec.js";

type Store = ReturnType<typeof createFieldMetricsStore>;
type EventScope = Pick<FieldMetricEventV1, "version" | "testId" | "roomCode">;
type Progress = { start?: number; end?: number; claimEvents: number };

const checkIns = new Map<string, FieldCheckInKind>([
  ["check-in-start", "start"], ["check-in-landmark", "landmark"],
  ["regroup-check-in", "regroup"], ["seeker-check-in", "seek-position"],
]);

export function isFieldTechnicalError(code: unknown): code is FieldTechnicalError {
  return code === "gps-denied" || code === "gps-unavailable" || code === "gps-timeout" || code === "connection";
}

function terminal(reason: string): FieldTerminalOutcome {
  switch (reason) {
    case "all_locked":
    case "solo_target_met":
    case "solo_impossible":
    case "scored":
      return "completed";
    case "regroup_timeout":
    case "missed_lock":
    case "time":
      return "time-limit";
    case "canceled":
      return "canceled";
    default:
      return "abandoned";
  }
}

function eventScope(session: LiveSession): EventScope | undefined {
  const { fieldTestId, fieldMetricsVersion, roomCode } = session.pass;
  if (!fieldTestId || fieldMetricsVersion !== 1 || session.qa) return;
  return { version: 1, testId: fieldTestId, roomCode };
}

function landmarkContext(session: LiveClaimSession, landmarkId: string | undefined) {
  return landmarkId && session.match.pack.geography.landmarks.some(landmark => landmark.id === landmarkId)
    ? { landmarkId } : {};
}

export function fieldParticipantId(testId: string, credentialHash: string): string {
  return createHash("sha256").update(testId).update("\0").update(credentialHash).digest("hex");
}

export function createFieldMetricsRecorder(
  store: Store, afterCommit: (write: () => void) => void,
  canonicalParticipant?: (testId: string, participantId: string) => string,
) {
  const progress = new WeakMap<LiveSession, Progress>();

  function enqueue(key: string, event: FieldMetricEventV1, now: number) {
    afterCommit(() => {
      try {
        const projected = canonicalParticipant && "participantId" in event
          ? { ...event, participantId: canonicalParticipant(event.testId, event.participantId) } : event;
        store.record(key, projected, now);
      } catch {
        // A telemetry write must never turn a committed gameplay action into a failure.
      }
    });
  }

  function lifecycle(session: LiveSession, now: number) {
    const scope = eventScope(session);
    if (!scope) return;
    const previous = progress.get(session) ?? { claimEvents: 0 };
    const next = { ...previous };
    const { startedAt, outcome, seats } = session.match;
    if (startedAt !== null && previous.start !== startedAt) {
      enqueue(`${scope.roomCode}:start`, { ...scope, at: startedAt, type: "session-start", source: "server" }, now);
      for (const seat of seats) {
        const participantId = fieldParticipantId(scope.testId, seat.credentialHash);
        enqueue(`${scope.roomCode}:${seat.seatId}:start`, {
          ...scope, at: startedAt, type: "participant-start", source: "server", participantId,
        }, now);
      }
      next.start = startedAt;
    }
    if (outcome && previous.end !== outcome.at) {
      enqueue(`${scope.roomCode}:end`, {
        ...scope, at: outcome.at, type: "session-end", source: "server", outcome: terminal(outcome.reason),
        ...(startedAt === null ? {} : { durationMs: Math.max(0, outcome.at - startedAt) }),
      }, now);
      next.end = outcome.at;
    }
    if (session.format === "claim-the-city") {
      const events = session.match.events;
      for (let index = previous.claimEvents; index < events.length; index++) {
        const event = events[index];
        const result = event.type === "challenge_failed" ? "rejected"
          : event.type === "locked" || event.type === "stolen" ? "completed"
            : undefined;
        const prior = events[index - 1];
        const bypassed = prior?.type === "card_played" && prior.detail === "instant_lock" &&
          prior.at === event.at && prior.seatId === event.seatId;
        if (!result || bypassed) continue;
        const seat = seats.find(seat => seat.seatId === event.seatId);
        if (!seat) continue;
        enqueue(`${scope.roomCode}:challenge:${index}`, {
          ...scope, at: event.at, type: "challenge", source: "server",
          outcome: result, participantId: fieldParticipantId(scope.testId, seat.credentialHash),
          ...landmarkContext(session, event.landmarkId),
        }, now);
      }
      next.claimEvents = events.length;
    }
    afterCommit(() => progress.set(session, next));
  }

  function action(
    session: LiveSession, seatId: string, credentialHash: string, actionId: string, type: string,
    reply: { error?: string; distanceMeters?: number }, beganChallenge: boolean, now: number, landmarkId?: string,
  ) {
    const scope = eventScope(session);
    if (!scope || typeof actionId !== "string" || !actionId || actionId.length > 100) return;
    const participantId = fieldParticipantId(scope.testId, credentialHash);
    const base = { ...scope, at: now, participantId, source: "server" as const };
    const key = (kind: string) => JSON.stringify([scope.roomCode, seatId, actionId, kind]);
    const { error, distanceMeters } = reply;
    const kind = checkIns.get(type);
    const gpsUnavailable = error === "invalid-fix" || error === "stale-fix" || error === "inaccurate-fix";
    const failedGps = gpsUnavailable || error === "outside-radius";
    // The engine supplies a distance only after evaluating a fixed-point check-in.
    // Seeker updates validate freshness without using a fixed checkpoint.
    const verifiedGps = typeof distanceMeters === "number" || (type === "seeker-check-in" && !error);
    if (kind && (failedGps || verifiedGps)) {
      const context = kind === "landmark" && session.format === "claim-the-city" ? landmarkContext(session, landmarkId) : {};
      enqueue(key("check-in"), { ...base, ...context, type: "check-in", kind, outcome: failedGps ? "rejected" : "verified" }, now);
      if (!error && beganChallenge) {
        enqueue(key("attempt"), { ...base, ...context, type: "challenge", outcome: "attempted" }, now);
      }
    }
    const technical = gpsUnavailable ? "gps-unavailable" : isFieldTechnicalError(error) ? error : undefined;
    if (technical) {
      enqueue(key("technical"), { ...base, type: "technical-error", error: technical }, now);
    }
    if (error) return;
    if (type === "ask" || type === "answer-question") {
      enqueue(key("clue"), { ...base, type: "clue", outcome: type === "ask" ? "asked" : "answered" }, now);
    }
    if (type === "leave" && session.match.startedAt !== null) {
      enqueue(key("leave"), { ...base, type: "participant-leave" }, now);
    }
  }

  function clientError(session: LiveSession, seatId: string, credentialHash: string, actionId: string, error: FieldTechnicalError, now: number) {
    const scope = eventScope(session);
    if (!scope) return;
    const participantId = fieldParticipantId(scope.testId, credentialHash);
    enqueue(`${scope.roomCode}:${seatId}:client:${actionId}`, {
      ...scope, at: now, type: "technical-error", source: "client", error, participantId,
    }, now);
  }

  return { lifecycle, action, clientError };
}
