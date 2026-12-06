import { randomBytes } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type {
  AuthUser,
  CommunityLedgerSummary,
  CommunityPayoutChannel,
  CommunityPayoutRequest,
  CommunityPayoutStatus,
  PackEarningsEntry,
} from "@kelana-ria/contracts";

const validChannels = new Set<CommunityPayoutChannel>(["bank-transfer", "e-wallet", "other"]);
const validStatuses = new Set<CommunityPayoutStatus>(["pending", "paid", "rejected", "canceled"]);

type PayoutRow = {
  payout_id: string;
  community_slug: string;
  community_name: string;
  amount_idr: number;
  status: CommunityPayoutStatus;
  recipient_label: string;
  payout_channel: CommunityPayoutChannel;
  recipient_note: string;
  requested_by_user_id: string;
  requested_by_name: string;
  requested_at: number;
  resolved_by_user_id: string | null;
  resolved_by_name: string | null;
  resolved_at: number | null;
  transfer_reference: string | null;
  resolution_note: string | null;
};

function toPayout(row: PayoutRow): CommunityPayoutRequest {
  return {
    payoutId: row.payout_id,
    communitySlug: row.community_slug,
    communityName: row.community_name,
    amountIdr: row.amount_idr,
    status: row.status,
    recipientLabel: row.recipient_label,
    payoutChannel: row.payout_channel,
    recipientNote: row.recipient_note,
    requestedByUserId: row.requested_by_user_id,
    requestedByName: row.requested_by_name,
    requestedAt: row.requested_at,
    resolvedByUserId: row.resolved_by_user_id,
    resolvedByName: row.resolved_by_name,
    resolvedAt: row.resolved_at,
    transferReference: row.transfer_reference,
    resolutionNote: row.resolution_note,
  };
}

function cleanText(value: unknown, minLength: number, maxLength: number): string | undefined {
  if (typeof value !== "string") return;
  const trimmed = value.trim();
  if (trimmed.length < minLength || trimmed.length > maxLength) return;
  return trimmed;
}

export function isPayoutStatus(value: unknown): value is CommunityPayoutStatus {
  return typeof value === "string" && validStatuses.has(value as CommunityPayoutStatus);
}

export function createCommunityPayoutStore(db: DatabaseSync) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS community_payout_requests (
      payout_id TEXT PRIMARY KEY,
      community_slug TEXT NOT NULL REFERENCES communities(slug),
      community_name TEXT NOT NULL,
      amount_idr INTEGER NOT NULL CHECK (amount_idr > 0),
      status TEXT NOT NULL CHECK (status IN ('pending', 'paid', 'rejected', 'canceled')),
      recipient_label TEXT NOT NULL,
      payout_channel TEXT NOT NULL CHECK (payout_channel IN ('bank-transfer', 'e-wallet', 'other')),
      recipient_note TEXT NOT NULL,
      requested_by_user_id TEXT NOT NULL,
      requested_by_name TEXT NOT NULL,
      requested_at INTEGER NOT NULL,
      resolved_by_user_id TEXT,
      resolved_by_name TEXT,
      resolved_at INTEGER,
      transfer_reference TEXT,
      resolution_note TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_community_payouts_slug
      ON community_payout_requests (community_slug, requested_at DESC);
    CREATE INDEX IF NOT EXISTS idx_community_payouts_status
      ON community_payout_requests (status, requested_at DESC);
  `);

  const insertStmt = db.prepare(`
    INSERT INTO community_payout_requests (
      payout_id, community_slug, community_name, amount_idr, status,
      recipient_label, payout_channel, recipient_note,
      requested_by_user_id, requested_by_name, requested_at
    ) VALUES (?, ?, ?, ?, 'pending', ?, ?, ?, ?, ?, ?)
  `);
  const getByIdStmt = db.prepare("SELECT * FROM community_payout_requests WHERE payout_id = ?");
  const listBySlugStmt = db.prepare(
    "SELECT * FROM community_payout_requests WHERE community_slug = ? ORDER BY requested_at DESC, payout_id DESC",
  );
  const listAllStmt = db.prepare(
    "SELECT * FROM community_payout_requests ORDER BY requested_at DESC, payout_id DESC",
  );
  const listByStatusStmt = db.prepare(
    "SELECT * FROM community_payout_requests WHERE status = ? ORDER BY requested_at DESC, payout_id DESC",
  );
  const resolveStmt = db.prepare(`
    UPDATE community_payout_requests
    SET status = ?, resolved_by_user_id = ?, resolved_by_name = ?, resolved_at = ?,
        transfer_reference = ?, resolution_note = ?
    WHERE payout_id = ? AND status = 'pending'
  `);

  function listForCommunity(slug: string): CommunityPayoutRequest[] {
    return (listBySlugStmt.all(slug) as PayoutRow[]).map(toPayout);
  }

  function listAll(status?: CommunityPayoutStatus): CommunityPayoutRequest[] {
    const rows = status ? (listByStatusStmt.all(status) as PayoutRow[]) : (listAllStmt.all() as PayoutRow[]);
    return rows.map(toPayout);
  }

  function summarize(
    communitySlug: string,
    earnings: readonly PackEarningsEntry[],
    payouts?: readonly CommunityPayoutRequest[],
  ): CommunityLedgerSummary {
    const items = payouts ?? listForCommunity(communitySlug);
    let grossIdr = 0;
    let platformFeeIdr = 0;
    let totalCreditIdr = 0;
    for (const entry of earnings) {
      grossIdr += entry.grossAmountIdr;
      platformFeeIdr += entry.platformFeeIdr;
      totalCreditIdr += entry.creatorShareIdr;
    }
    let pendingPayoutIdr = 0;
    let paidOutIdr = 0;
    for (const item of items) {
      if (item.status === "pending") pendingPayoutIdr += item.amountIdr;
      else if (item.status === "paid") paidOutIdr += item.amountIdr;
    }
    const availableBalanceIdr = Math.max(0, totalCreditIdr - pendingPayoutIdr - paidOutIdr);
    return {
      communitySlug,
      grossIdr,
      platformFeeIdr,
      totalCreditIdr,
      pendingPayoutIdr,
      paidOutIdr,
      availableBalanceIdr,
    };
  }

  function createRequest(
    input: {
      communitySlug: string;
      communityName: string;
      amountIdr: unknown;
      recipientLabel: unknown;
      payoutChannel: unknown;
      recipientNote: unknown;
    },
    availableBalanceIdr: number,
    requester: Pick<AuthUser, "userId" | "displayName">,
    now: number,
  ): { ok: true; payout: CommunityPayoutRequest } | { ok: false; status: 400 | 409; error: string } {
    const amount = typeof input.amountIdr === "number" ? input.amountIdr : Number(input.amountIdr);
    if (!Number.isSafeInteger(amount) || amount <= 0) {
      return { ok: false, status: 400, error: "invalid-payout-amount" };
    }
    const recipientLabel = cleanText(input.recipientLabel, 2, 80);
    const payoutChannel = typeof input.payoutChannel === "string" && validChannels.has(input.payoutChannel as CommunityPayoutChannel)
      ? (input.payoutChannel as CommunityPayoutChannel)
      : undefined;
    const recipientNote = cleanText(input.recipientNote, 2, 240);
    if (!recipientLabel || !payoutChannel || !recipientNote) {
      return { ok: false, status: 400, error: "invalid-payout-details" };
    }
    if (amount > availableBalanceIdr) {
      return { ok: false, status: 409, error: "insufficient-community-balance" };
    }
    const payoutId = `pay-${randomBytes(5).toString("hex")}`;
    insertStmt.run(
      payoutId,
      input.communitySlug,
      input.communityName,
      amount,
      recipientLabel,
      payoutChannel,
      recipientNote,
      requester.userId,
      requester.displayName,
      now,
    );
    const stored = getByIdStmt.get(payoutId) as PayoutRow;
    return { ok: true, payout: toPayout(stored) };
  }

  function cancelRequest(
    communitySlug: string,
    payoutId: string,
    actor: Pick<AuthUser, "userId" | "displayName">,
    now: number,
  ): { ok: true; payout: CommunityPayoutRequest } | { ok: false; status: 404 | 409; error: string } {
    const existing = getByIdStmt.get(payoutId) as PayoutRow | undefined;
    if (!existing || existing.community_slug !== communitySlug) {
      return { ok: false, status: 404, error: "payout-not-found" };
    }
    if (existing.status !== "pending") {
      return { ok: false, status: 409, error: "invalid-payout-status" };
    }
    const updated = resolveStmt.run("canceled", actor.userId, actor.displayName, now, null, "Dibatalkan oleh pemilik komunitas.", payoutId);
    if (!updated.changes) return { ok: false, status: 409, error: "invalid-payout-status" };
    return { ok: true, payout: toPayout(getByIdStmt.get(payoutId) as PayoutRow) };
  }

  function resolveRequest(
    payoutId: string,
    decision: "paid" | "rejected",
    operator: Pick<AuthUser, "userId" | "displayName">,
    details: { transferReference?: unknown; resolutionNote?: unknown },
    now: number,
  ): { ok: true; payout: CommunityPayoutRequest } | { ok: false; status: 400 | 404 | 409; error: string } {
    const existing = getByIdStmt.get(payoutId) as PayoutRow | undefined;
    if (!existing) return { ok: false, status: 404, error: "payout-not-found" };
    if (existing.status !== "pending") return { ok: false, status: 409, error: "invalid-payout-status" };

    let transferReference: string | null = null;
    let resolutionNote: string | null = null;
    if (decision === "paid") {
      const ref = cleanText(details.transferReference, 2, 120);
      if (!ref) return { ok: false, status: 400, error: "invalid-payout-resolution" };
      transferReference = ref;
      const optionalNote = typeof details.resolutionNote === "string" ? details.resolutionNote.trim() : "";
      if (optionalNote.length > 240) return { ok: false, status: 400, error: "invalid-payout-resolution" };
      resolutionNote = optionalNote || null;
    } else {
      const reason = cleanText(details.resolutionNote, 2, 240);
      if (!reason) return { ok: false, status: 400, error: "invalid-payout-resolution" };
      resolutionNote = reason;
    }

    const updated = resolveStmt.run(
      decision,
      operator.userId,
      operator.displayName,
      now,
      transferReference,
      resolutionNote,
      payoutId,
    );
    if (!updated.changes) return { ok: false, status: 409, error: "invalid-payout-status" };
    return { ok: true, payout: toPayout(getByIdStmt.get(payoutId) as PayoutRow) };
  }

  return { listForCommunity, listAll, summarize, createRequest, cancelRequest, resolveRequest };
}
