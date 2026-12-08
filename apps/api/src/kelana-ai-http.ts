import type { IncomingMessage, ServerResponse } from "node:http";
import type { AuthUser } from "@kelana-ria/contracts";
import { hasJsonBody, isId, isObject, json, requestBody } from "./http.js";
import { maxStudioKnowledgeBody } from "./studio-document-parser.js";
import type { StoredRulebookRecord } from "./rulebook-store.js";
import type { createKelanaAiService, KelanaActor, KelanaResult } from "./kelana-ai-service.js";

const BASE = "/api/rulebooks/studio/kelana";
const SSE_KEEPALIVE_MS = 15_000;
const PRIVATE_HEADERS = { "Cache-Control": "no-store" };

type Service = ReturnType<typeof createKelanaAiService>;

export type KelanaHttpDeps = {
  service: Service;
  requireSignedIn: (request: IncomingMessage, response: ServerResponse, ts: number) => { cred: string; user: AuthUser } | null;
  privateValuesFor: (request: IncomingMessage, user: AuthUser) => string[];
  projectRecord: (record: StoredRulebookRecord, isOfficialManager: boolean) => unknown;
  activeSseStreams: Set<() => void>;
  now: () => number;
};

function sendResult<T>(response: ServerResponse, result: KelanaResult<T>): void {
  const headers = { ...PRIVATE_HEADERS, ...(result.headers ?? {}) };
  if (result.ok) {
    json(response, result.status ?? 200, { ok: true, ...result.data }, headers);
    return;
  }
  json(
    response,
    result.status,
    { ok: false, error: result.error, ...(result.message ? { message: result.message } : {}), ...(result.extra ?? {}) },
    headers,
  );
}

async function readJsonBody(
  request: IncomingMessage,
  response: ServerResponse,
  maxBytes: number,
): Promise<Record<string, unknown> | null> {
  if (!hasJsonBody(request)) {
    json(response, 415, { error: "invalid-request" }, PRIVATE_HEADERS);
    return null;
  }
  const raw = await requestBody(request, maxBytes);
  if (raw === undefined) {
    json(response, 413, { error: "document-too-large" }, PRIVATE_HEADERS);
    return null;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    json(response, 400, { error: "invalid-request" }, PRIVATE_HEADERS);
    return null;
  }
  if (!isObject(parsed)) {
    json(response, 400, { error: "invalid-request" }, PRIVATE_HEADERS);
    return null;
  }
  return parsed;
}

export function createKelanaAiHttpHandler(deps: KelanaHttpDeps) {
  const { service, requireSignedIn, privateValuesFor, projectRecord, activeSseStreams, now } = deps;

  function toActor(request: IncomingMessage, signedIn: { cred: string; user: AuthUser }): KelanaActor {
    return {
      userId: signedIn.user.userId,
      cred: signedIn.cred,
      displayName: signedIn.user.displayName,
      email: signedIn.user.email,
      isAdmin: signedIn.user.role === "admin",
      isOfficialManager: Boolean(signedIn.user.isOfficialManager),
      privateValues: privateValuesFor(request, signedIn.user),
    };
  }

  return async function handleKelanaAi(request: IncomingMessage, response: ServerResponse, url: URL): Promise<boolean> {
    const path = url.pathname;
    if (path !== BASE && !path.startsWith(BASE + "/")) return false;

    const method = request.method ?? "GET";
    const signedIn = requireSignedIn(request, response, now());
    if (!signedIn) return true;
    const actor = toActor(request, signedIn);

    const sub = path.slice(BASE.length) || "/";

    // GET /presets
    if (method === "GET" && sub === "/presets") {
      json(response, 200, { ok: true, presets: service.listAreaPresets() }, PRIVATE_HEADERS);
      return true;
    }

    // GET /usage
    if (method === "GET" && sub === "/usage") {
      sendResult(response, service.getQuota(actor));
      return true;
    }

    // GET /sessions | POST /sessions
    if (sub === "/sessions") {
      if (method === "GET") {
        sendResult(response, service.listSessions(actor));
        return true;
      }
      if (method === "POST") {
        const body = await readJsonBody(request, response, maxStudioKnowledgeBody);
        if (!body) return true;
        sendResult(response, await service.createSession(actor, body));
        return true;
      }
      json(response, 405, { error: "method-not-allowed" }, PRIVATE_HEADERS);
      return true;
    }

    // GET /draft-context?packId=&version=
    if (method === "GET" && sub === "/draft-context") {
      const packId = url.searchParams.get("packId");
      const version = Number(url.searchParams.get("version"));
      if (!isId(packId) || !Number.isSafeInteger(version) || version < 1) {
        json(response, 400, { error: "invalid-request" }, PRIVATE_HEADERS);
        return true;
      }
      sendResult(response, service.getSessionForPack(actor, packId, version));
      return true;
    }

    // /sessions/:sessionId
    const sessionMatch = /^\/sessions\/([\w-]+)$/.exec(sub);
    if (sessionMatch) {
      const sessionId = sessionMatch[1];
      if (method === "GET") {
        sendResult(response, service.getSession(actor, sessionId));
        return true;
      }
      if (method === "DELETE") {
        sendResult(response, service.deleteSession(actor, sessionId));
        return true;
      }
      json(response, 405, { error: "method-not-allowed" }, PRIVATE_HEADERS);
      return true;
    }

    // POST /sessions/:sessionId/guides
    const guideAddMatch = /^\/sessions\/([\w-]+)\/guides$/.exec(sub);
    if (guideAddMatch && method === "POST") {
      const body = await readJsonBody(request, response, maxStudioKnowledgeBody);
      if (!body) return true;
      sendResult(response, await service.attachSessionGuide(actor, guideAddMatch[1], body));
      return true;
    }

    // DELETE /sessions/:sessionId/guides/:docId
    const guideDelMatch = /^\/sessions\/([\w-]+)\/guides\/([\w-]+)$/.exec(sub);
    if (guideDelMatch && method === "DELETE") {
      sendResult(response, service.removeSessionGuide(actor, guideDelMatch[1], guideDelMatch[2]));
      return true;
    }

    // POST /sessions/:sessionId/brief
    const briefMatch = /^\/sessions\/([\w-]+)\/brief$/.exec(sub);
    if (briefMatch && method === "POST") {
      const body = await readJsonBody(request, response, 128 * 1024);
      if (!body) return true;
      sendResult(response, await service.updateBrief(actor, briefMatch[1], body));
      return true;
    }

    // POST /sessions/:sessionId/plan
    const planMatch = /^\/sessions\/([\w-]+)\/plan$/.exec(sub);
    if (planMatch && method === "POST") {
      const body = await readJsonBody(request, response, 128 * 1024);
      if (!body) return true;
      sendResult(response, await service.upsertPlan(actor, planMatch[1], body));
      return true;
    }

    // POST /sessions/:sessionId/plan/approve
    const approveMatch = /^\/sessions\/([\w-]+)\/plan\/approve$/.exec(sub);
    if (approveMatch && method === "POST") {
      const body = await readJsonBody(request, response, 16 * 1024);
      if (!body) return true;
      sendResult(response, service.approvePlan(actor, approveMatch[1], body));
      return true;
    }

    // POST /sessions/:sessionId/generate
    const genMatch = /^\/sessions\/([\w-]+)\/generate$/.exec(sub);
    if (genMatch && method === "POST") {
      const body = await readJsonBody(request, response, 32 * 1024);
      if (!body) return true;
      sendResult(response, service.startGeneration(actor, genMatch[1], body));
      return true;
    }

    // GET /jobs/:jobId
    const jobMatch = /^\/jobs\/([\w-]+)$/.exec(sub);
    if (jobMatch && method === "GET") {
      sendResult(response, service.getJob(actor, jobMatch[1]));
      return true;
    }

    // GET /jobs/:jobId/events (SSE)
    const jobEventsMatch = /^\/jobs\/([\w-]+)\/events$/.exec(sub);
    if (jobEventsMatch && method === "GET") {
      const rawAfter = Number(url.searchParams.get("afterSeq") ?? request.headers["last-event-id"] ?? 0);
      const afterSeq = Number.isFinite(rawAfter) && rawAfter >= 0 ? Math.floor(rawAfter) : 0;
      let closed = false;
      let keepalive: ReturnType<typeof setInterval> | undefined;
      let unsubscribe: (() => void) | undefined;
      const cleanup = () => {
        if (closed) return;
        closed = true;
        activeSseStreams.delete(cleanup);
        clearInterval(keepalive);
        unsubscribe?.();
        if (!response.destroyed && !response.writableEnded) response.end();
      };
      const isTerminal = (status: string) =>
        status === "completed" || status === "failed" || status === "cancelled" || status === "partial";
      const subRes = service.subscribeJob(actor, jobEventsMatch[1], afterSeq, (event, job) => {
        if (closed || response.destroyed || response.writableEnded) return;
        response.write(`id: ${event.seq}\nevent: job\ndata: ${JSON.stringify({ event, job })}\n\n`);
        if (isTerminal(job.status)) cleanup();
      });
      if (!subRes.ok) {
        sendResult(response, subRes);
        return true;
      }
      unsubscribe = subRes.unsubscribe;
      activeSseStreams.add(cleanup);
      response.writeHead(200, {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-store, no-transform",
        Connection: "keep-alive",
      });
      response.write(`event: snapshot\ndata: ${JSON.stringify({ job: subRes.job, replayed: subRes.missed.length })}\n\n`);
      for (const missed of subRes.missed) {
        response.write(`id: ${missed.seq}\nevent: job\ndata: ${JSON.stringify({ event: missed, job: subRes.job })}\n\n`);
      }
      if (isTerminal(subRes.job.status)) {
        cleanup();
        return true;
      }
      keepalive = setInterval(() => {
        if (!closed && !response.destroyed && !response.writableEnded) response.write(": keepalive\n\n");
      }, SSE_KEEPALIVE_MS);
      keepalive.unref();
      request.on("close", cleanup);
      response.on("close", cleanup);
      return true;
    }

    // POST /jobs/:jobId/cancel
    const jobCancelMatch = /^\/jobs\/([\w-]+)\/cancel$/.exec(sub);
    if (jobCancelMatch && method === "POST") {
      sendResult(response, service.cancelJob(actor, jobCancelMatch[1]));
      return true;
    }

    // POST /jobs/:jobId/retry
    const jobRetryMatch = /^\/jobs\/([\w-]+)\/retry$/.exec(sub);
    if (jobRetryMatch && method === "POST") {
      sendResult(response, service.retryJob(actor, jobRetryMatch[1]));
      return true;
    }

    // POST /jobs/:jobId/apply
    const jobApplyMatch = /^\/jobs\/([\w-]+)\/apply$/.exec(sub);
    if (jobApplyMatch && method === "POST") {
      const body = await readJsonBody(request, response, 128 * 1024);
      if (!body) return true;
      const res = service.applyJob(actor, jobApplyMatch[1], body);
      if (!res.ok) {
        sendResult(response, res);
        return true;
      }
      const { record, ...rest } = res.data;
      json(response, 200, { ok: true, ...rest, record: projectRecord(record, actor.isOfficialManager) }, PRIVATE_HEADERS);
      return true;
    }

    // POST /edit/propose
    if (sub === "/edit/propose" && method === "POST") {
      const body = await readJsonBody(request, response, 128 * 1024);
      if (!body) return true;
      sendResult(response, await service.proposeEdit(actor, body));
      return true;
    }

    // POST /changesets/:changesetId/apply
    const csApplyMatch = /^\/changesets\/([\w-]+)\/apply$/.exec(sub);
    if (csApplyMatch && method === "POST") {
      const body = await readJsonBody(request, response, 128 * 1024);
      if (!body) return true;
      const res = service.applyChangeset(actor, csApplyMatch[1], body);
      if (!res.ok) {
        sendResult(response, res);
        return true;
      }
      const { record, ...rest } = res.data;
      json(response, 200, { ok: true, ...rest, record: projectRecord(record, actor.isOfficialManager) }, PRIVATE_HEADERS);
      return true;
    }

    // POST /changesets/:changesetId/skip
    const csSkipMatch = /^\/changesets\/([\w-]+)\/skip$/.exec(sub);
    if (csSkipMatch && method === "POST") {
      const body = await readJsonBody(request, response, 32 * 1024);
      if (!body) return true;
      sendResult(response, service.skipChangesetOps(actor, csSkipMatch[1], body));
      return true;
    }

    // GET /chat/threads?packId=&version=
    if (sub === "/chat/threads" && method === "GET") {
      const packId = url.searchParams.get("packId");
      const version = Number(url.searchParams.get("version"));
      if (!isId(packId) || !Number.isSafeInteger(version) || version < 1) {
        json(response, 400, { error: "invalid-request" }, PRIVATE_HEADERS);
        return true;
      }
      sendResult(response, service.listChatThreads(actor, packId, version));
      return true;
    }

    // GET | DELETE /chat/threads/:threadId
    const threadMatch = /^\/chat\/threads\/([\w-]+)$/.exec(sub);
    if (threadMatch) {
      if (method === "GET") {
        sendResult(response, service.getChatThread(actor, threadMatch[1]));
        return true;
      }
      if (method === "DELETE") {
        sendResult(response, service.deleteChatThread(actor, threadMatch[1]));
        return true;
      }
      json(response, 405, { error: "method-not-allowed" }, PRIVATE_HEADERS);
      return true;
    }

    // POST /chat/messages
    if (sub === "/chat/messages" && method === "POST") {
      const body = await readJsonBody(request, response, 64 * 1024);
      if (!body) return true;
      sendResult(response, service.sendChatMessage(actor, body));
      return true;
    }

    // GET /chat/runs/:runId
    const chatRunMatch = /^\/chat\/runs\/([\w-]+)$/.exec(sub);
    if (chatRunMatch && method === "GET") {
      sendResult(response, service.getChatRun(actor, chatRunMatch[1]));
      return true;
    }

    // GET /chat/runs/:runId/events (SSE)
    const chatRunEventsMatch = /^\/chat\/runs\/([\w-]+)\/events$/.exec(sub);
    if (chatRunEventsMatch && method === "GET") {
      const rawAfter = Number(url.searchParams.get("afterSeq") ?? request.headers["last-event-id"] ?? 0);
      const afterSeq = Number.isFinite(rawAfter) && rawAfter >= 0 ? Math.floor(rawAfter) : 0;
      let closed = false;
      let keepalive: ReturnType<typeof setInterval> | undefined;
      let unsubscribe: (() => void) | undefined;
      const cleanup = () => {
        if (closed) return;
        closed = true;
        activeSseStreams.delete(cleanup);
        clearInterval(keepalive);
        unsubscribe?.();
        if (!response.destroyed && !response.writableEnded) response.end();
      };
      const isTerminal = (status: string) =>
        status === "completed" || status === "failed" || status === "cancelled";
      const subRes = service.subscribeChatRun(actor, chatRunEventsMatch[1], afterSeq, (event, run) => {
        if (closed || response.destroyed || response.writableEnded) return;
        response.write(`id: ${event.seq}\nevent: run\ndata: ${JSON.stringify({ event, run })}\n\n`);
        if (isTerminal(run.status)) cleanup();
      });
      if (!subRes.ok) {
        sendResult(response, subRes);
        return true;
      }
      unsubscribe = subRes.unsubscribe;
      activeSseStreams.add(cleanup);
      response.writeHead(200, {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-store, no-transform",
        Connection: "keep-alive",
      });
      response.write(`event: snapshot\ndata: ${JSON.stringify({ run: subRes.run, replayed: subRes.missed.length })}\n\n`);
      for (const missed of subRes.missed) {
        response.write(`id: ${missed.seq}\nevent: run\ndata: ${JSON.stringify({ event: missed, run: subRes.run })}\n\n`);
      }
      if (isTerminal(subRes.run.status)) {
        cleanup();
        return true;
      }
      keepalive = setInterval(() => {
        if (!closed && !response.destroyed && !response.writableEnded) response.write(": keepalive\n\n");
      }, SSE_KEEPALIVE_MS);
      keepalive.unref();
      request.on("close", cleanup);
      response.on("close", cleanup);
      return true;
    }

    // POST /chat/runs/:runId/cancel
    const chatRunCancelMatch = /^\/chat\/runs\/([\w-]+)\/cancel$/.exec(sub);
    if (chatRunCancelMatch && method === "POST") {
      sendResult(response, service.cancelChatRun(actor, chatRunCancelMatch[1]));
      return true;
    }

    // POST /undo
    if (sub === "/undo" && method === "POST") {
      const body = await readJsonBody(request, response, 32 * 1024);
      if (!body) return true;
      const res = service.undoApply(actor, body);
      if (!res.ok) {
        sendResult(response, res);
        return true;
      }
      const { record, ...rest } = res.data;
      json(response, 200, { ok: true, ...rest, record: projectRecord(record, actor.isOfficialManager) }, PRIVATE_HEADERS);
      return true;
    }

    // GET /review?packId=&version= | POST /review
    if (sub === "/review") {
      if (method === "GET") {
        const packId = url.searchParams.get("packId");
        const version = Number(url.searchParams.get("version"));
        if (!isId(packId) || !Number.isSafeInteger(version) || version < 1) {
          json(response, 400, { error: "invalid-request" }, PRIVATE_HEADERS);
          return true;
        }
        sendResult(response, service.getLatestReview(actor, packId, version));
        return true;
      }
      if (method === "POST") {
        const body = await readJsonBody(request, response, 64 * 1024);
        if (!body) return true;
        sendResult(response, await service.runReview(actor, body));
        return true;
      }
      json(response, 405, { error: "method-not-allowed" }, PRIVATE_HEADERS);
      return true;
    }

    // POST /review/:reviewId/finding
    const findingMatch = /^\/review\/([\w-]+)\/finding$/.exec(sub);
    if (findingMatch && method === "POST") {
      const body = await readJsonBody(request, response, 16 * 1024);
      if (!body) return true;
      sendResult(response, service.updateFindingState(actor, findingMatch[1], body));
      return true;
    }

    // POST /review/:reviewId/survey
    const surveyMatch = /^\/review\/([\w-]+)\/survey$/.exec(sub);
    if (surveyMatch && method === "POST") {
      const body = await readJsonBody(request, response, 16 * 1024);
      if (!body) return true;
      sendResult(response, service.updateSurveyCheck(actor, surveyMatch[1], body));
      return true;
    }

    json(response, 404, { error: "not-found" }, PRIVATE_HEADERS);
    return true;
  };
}
