import type { DatabaseSync } from "node:sqlite";
import type { PackOrderSummary } from "@kelana-ria/contracts";
import { isObject } from "./http.js";
import { acceptedProductionPayment, productionOrderIdPattern, type MidtransStatusResult } from "./midtrans-adapter.js";

const pageSize = 50;
const reportLimit = 1000;
const jakartaOffsetMs = 7 * 60 * 60_000;
const dayMs = 24 * 60 * 60_000;

type PaymentOrder = Pick<PackOrderSummary, "orderId" | "packId" | "version" | "currency" | "grossAmountIdr" |
  "status" | "createdAt" | "expiresAt" | "settledAt">;
type PaymentObservation = {
  observedAt: number;
  state: "unknown" | "unavailable" | "pending" | "closed" | "review" | "settled" | "unfulfilled" |
    "late" | "refund" | "dispute" | "disagreement";
  providerStatus: MidtransStatusResult["transactionStatus"] | null;
  providerAmountIdr: number | null;
  providerCurrencyVerified: boolean | null;
  fulfilledNow: boolean;
};

type AuditRow = { auditId: number; operatorId: string; requestId: string; payload: string };

export function paymentObservation(order: PaymentOrder, observedAt: number,
  outcome: MidtransStatusResult | "unknown" | "unavailable", fulfilledNow: boolean): PaymentObservation {
  if (typeof outcome === "string") return {
    observedAt, state: outcome, providerStatus: null, providerAmountIdr: null, providerCurrencyVerified: null, fulfilledNow,
  };
  const providerStatus = outcome.transactionStatus;
  const providerCurrencyVerified = outcome.currency === "IDR";
  let state: PaymentObservation["state"];
  if (providerStatus === "refund" || providerStatus === "partial_refund") state = "refund";
  else if (providerStatus === "chargeback" || providerStatus === "partial_chargeback") state = "dispute";
  else if (!providerCurrencyVerified || order.grossAmountIdr !== outcome.grossAmountIdr) state = "disagreement";
  else if (acceptedProductionPayment(outcome)) {
    state = order.status === "settled" ? "settled" : observedAt >= order.expiresAt ? "late" : "unfulfilled";
  } else if (order.status === "settled") state = "disagreement";
  else if (providerStatus === "pending") state = "pending";
  else if (["cancel", "expire", "deny", "failure"].includes(providerStatus)) state = "closed";
  else state = "review";
  return { observedAt, state, providerStatus, providerAmountIdr: outcome.grossAmountIdr, providerCurrencyVerified, fulfilledNow };
}

function readOrder(row?: { payload: string }): PaymentOrder | undefined {
  if (!row) return;
  const { orderId, packId, version, currency, grossAmountIdr, status, createdAt, expiresAt, settledAt } =
    JSON.parse(row.payload) as PackOrderSummary;
  return { orderId, packId, version, currency, grossAmountIdr, status, createdAt, expiresAt, settledAt };
}

function readAudit(row: AuditRow) {
  const { auditId, operatorId, requestId } = row;
  return { auditId, operatorId, requestId, ...JSON.parse(row.payload) as PaymentObservation };
}

type ProviderSettlement = { orderId: string; grossAmountIdr: number; feeHundredths: bigint };

function parseSettlements(records: unknown): Map<string, ProviderSettlement> | undefined {
  if (!Array.isArray(records) || records.length > reportLimit) return;
  const result = new Map<string, ProviderSettlement>();
  for (const record of records) {
    if (!isObject(record) || Object.keys(record).length !== 3 || typeof record.orderId !== "string" ||
        !productionOrderIdPattern.test(record.orderId) || result.has(record.orderId) ||
        typeof record.grossAmountIdr !== "number" || !Number.isSafeInteger(record.grossAmountIdr) || record.grossAmountIdr <= 0 ||
        typeof record.providerFeeIdr !== "string" || !/^\d{1,15}(?:\.\d{1,2})?$/.test(record.providerFeeIdr)) return;
    const [whole, fraction = ""] = record.providerFeeIdr.split(".");
    const feeHundredths = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"));
    result.set(record.orderId, { orderId: record.orderId, grossAmountIdr: record.grossAmountIdr, feeHundredths });
  }
  return result;
}

function feeDecimal(hundredths: bigint): string {
  return `${hundredths / 100n}.${(hundredths % 100n).toString().padStart(2, "0")}`;
}

export function createPaymentReconciliation(db: DatabaseSync, merchantScope: string | undefined) {
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_rulebook_production_orders_merchant
      ON rulebook_production_orders (merchant_scope, order_id);
    CREATE TABLE IF NOT EXISTS rulebook_payment_audit (
      audit_id INTEGER PRIMARY KEY,
      order_id TEXT NOT NULL REFERENCES rulebook_production_orders(order_id),
      operator_id TEXT NOT NULL,
      request_id TEXT NOT NULL,
      payload TEXT NOT NULL,
      UNIQUE (order_id, operator_id, request_id)
    );
    CREATE INDEX IF NOT EXISTS idx_rulebook_payment_audit_order ON rulebook_payment_audit (order_id, audit_id);
  `);
  const getOrder = db.prepare(`SELECT o.payload FROM rulebook_orders o JOIN rulebook_production_orders p USING (order_id)
    WHERE p.merchant_scope = ? AND o.order_id = ?`);
  const listOrders = db.prepare(`SELECT o.payload FROM rulebook_orders o JOIN rulebook_production_orders p USING (order_id)
    WHERE p.merchant_scope = ? AND p.order_id > ? AND (? = 0
      OR EXISTS (SELECT 1 FROM rulebook_payment_exceptions e WHERE e.order_id = p.order_id)
      OR EXISTS (SELECT 1 FROM rulebook_payment_audit a WHERE a.order_id = p.order_id
        AND json_extract(a.payload, '$.state') IN ('unknown', 'unavailable', 'late', 'refund', 'dispute', 'disagreement')))
    ORDER BY p.order_id LIMIT ?`);
  const getExceptions = db.prepare(`SELECT reason, provider_status AS providerStatus, observed_at AS observedAt
    FROM rulebook_payment_exceptions WHERE order_id = ? ORDER BY observed_at, reason, provider_status`);
  const auditPage = db.prepare(`SELECT audit_id AS auditId, operator_id AS operatorId, request_id AS requestId, payload
    FROM rulebook_payment_audit WHERE order_id = ? AND audit_id > ? ORDER BY audit_id LIMIT ?`);
  const auditByRequest = db.prepare(`SELECT audit_id AS auditId, operator_id AS operatorId, request_id AS requestId, payload
    FROM rulebook_payment_audit WHERE order_id = ? AND operator_id = ? AND request_id = ?`);
  const insertAudit = db.prepare(`INSERT INTO rulebook_payment_audit (order_id, operator_id, request_id, payload)
    VALUES (?, ?, ?, ?) ON CONFLICT (order_id, operator_id, request_id) DO NOTHING`);
  const dailySettlements = db.prepare(`SELECT o.payload FROM rulebook_orders o JOIN rulebook_production_orders p USING (order_id)
    JOIN rulebook_earnings e USING (order_id)
    WHERE p.merchant_scope = ? AND json_extract(o.payload, '$.settledAt') >= ? AND json_extract(o.payload, '$.settledAt') < ?
    ORDER BY p.order_id LIMIT ?`);

  function order(orderId: string) {
    return merchantScope ? readOrder(getOrder.get(merchantScope, orderId) as { payload: string } | undefined) : undefined;
  }

  function existingAudit(orderId: string, operatorId: string, requestId: string) {
    const row = auditByRequest.get(orderId, operatorId, requestId) as AuditRow | undefined;
    return row && readAudit(row);
  }

  return {
    order,
    list(after: string, exceptionsOnly: boolean) {
      if (!merchantScope) return { orders: [], next: null };
      const rows = (listOrders.all(merchantScope, after, Number(exceptionsOnly), pageSize + 1) as { payload: string }[])
        .map(row => readOrder(row)!);
      const orders = rows.slice(0, pageSize);
      return { orders, next: rows.length > pageSize ? orders.at(-1)!.orderId : null };
    },
    detail(orderId: string, after: number) {
      const record = order(orderId);
      if (!record) return;
      const rows = auditPage.all(orderId, after, pageSize + 1) as AuditRow[];
      const observations = rows.slice(0, pageSize).map(readAudit);
      return { order: record, exceptions: getExceptions.all(orderId), observations,
        next: rows.length > pageSize ? observations.at(-1)!.auditId : null };
    },
    existingAudit,
    record(orderId: string, operatorId: string, requestId: string, observation: PaymentObservation) {
      const result = insertAudit.run(orderId, operatorId, requestId, JSON.stringify(observation));
      return { observation: existingAudit(orderId, operatorId, requestId)!, duplicate: !result.changes };
    },
    dailyReport(day: unknown, records: unknown) {
      if (!merchantScope || typeof day !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return;
      const start = Date.parse(`${day}T00:00:00+07:00`);
      if (!Number.isFinite(start) || new Date(start + jakartaOffsetMs).toISOString().slice(0, 10) !== day) return;
      const provider = parseSettlements(records);
      if (!provider) return;
      const local = (dailySettlements.all(merchantScope, start, start + dayMs, reportLimit + 1) as { payload: string }[])
        .map(row => readOrder(row)!);
      if (local.length > reportLimit) return { error: "payment-report-limit" as const };
      const mismatches = [];
      for (const record of local) {
        const observed = provider.get(record.orderId);
        if (!observed) mismatches.push({ orderId: record.orderId, reason: "missing-provider-record", localGrossIdr: record.grossAmountIdr });
        else if (observed.grossAmountIdr !== record.grossAmountIdr) mismatches.push({ orderId: record.orderId,
          reason: "gross-mismatch", localGrossIdr: record.grossAmountIdr, providerGrossIdr: observed.grossAmountIdr });
      }
      const localIds = new Set(local.map(record => record.orderId));
      for (const observed of provider.values()) {
        if (localIds.has(observed.orderId)) continue;
        const known = order(observed.orderId);
        mismatches.push({ orderId: observed.orderId,
          reason: known?.status === "settled" ? "confirmation-outside-day" : "missing-local-receipt",
          providerGrossIdr: observed.grossAmountIdr, ...(known?.status === "settled" && { localSettledAt: known.settledAt }) });
      }
      const imported = [...provider.values()];
      return {
        day, timeZone: "Asia/Jakarta", source: "operator-supplied-midtrans-map",
        local: { count: local.length, grossIdr: local.reduce((sum, row) => sum + BigInt(row.grossAmountIdr), 0n).toString() },
        provider: { count: imported.length, grossIdr: imported.reduce((sum, row) => sum + BigInt(row.grossAmountIdr), 0n).toString(),
          feeIdr: feeDecimal(imported.reduce((sum, row) => sum + row.feeHundredths, 0n)) },
        mismatches,
      };
    },
  };
}
