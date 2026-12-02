import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createMidtransProductionAdapter, signMidtransNotification } from "../dist/midtrans-adapter.js";
import { readRuntimeConfig } from "../dist/runtime-config.js";

const key = "Mid-server-synthetic-fixture";
const orderId = "KRP-" + "a".repeat(32);
const snapOrigin = "https://app.midtrans.com";
const statusUrl = `https://api.midtrans.com/v2/${orderId}/status`;
const product = { packId: "fixture-paid-seek", version: 2, priceIdr: 30_000 };
const backendOrder = { orderId, grossAmountIdr: product.priceIdr, ...product, title: "Fixture order" };
const accepted = {
  order_id: orderId, status_code: "200", transaction_status: "settlement", fraud_status: "accept",
  gross_amount: "30000.00", currency: "IDR", payment_type: "qris",
};

test("production Snap and status use fixed HTTPS endpoints, approved methods and the production order namespace", async () => {
  const requests = [];
  const adapter = createMidtransProductionAdapter({ serverKey: key, enabledPayments: ["qris"],
    fetchImpl: async (url, init) => {
      requests.push({ url, init });
      assert.equal(init.redirect, "error");
      assert.equal(init.headers.Authorization, `Basic ${Buffer.from(`${key}:`).toString("base64")}`);
      return init.method === "POST"
        ? Response.json({ token: "fixture-token", redirect_url: snapOrigin + "/snap/v2/vtweb/fixture-token" })
        : Response.json(accepted);
    },
  });
  const checkout = await adapter.createSnapTransaction(backendOrder);
  assert.equal(checkout.mode, "midtrans-production");
  assert.equal(requests[0].url, snapOrigin + "/snap/v1/transactions");
  const payload = JSON.parse(requests[0].init.body);
  assert.deepEqual(payload.transaction_details, { order_id: orderId, gross_amount: 30_000 });
  assert.deepEqual(payload.enabled_payments, ["qris"]);
  assert.equal(payload.item_details[0].price, 30_000);
  assert.equal((await adapter.fetchTransactionStatus(orderId)).mode, "midtrans-production");
  assert.equal(requests[1].url, statusUrl);
  const signature_key = signMidtransNotification({ orderId, statusCode: "200", grossAmount: "30000.00", serverKey: key });
  assert.equal(adapter.verifySignature({ ...accepted, signature_key }), true);
  assert.equal(adapter.verifySignature({ ...accepted, gross_amount: "1.00", signature_key }), false);
  assert.equal(adapter.verifySignature({ ...accepted, order_id: "KRB-old-order", signature_key }), false);
  await assert.rejects(adapter.fetchTransactionStatus("KRB-old-order"), /Invalid Midtrans production order/);
  assert.equal(requests.length, 2);
});

test("production transport bounds network retry to status lookups and rejects untrusted response data", async () => {
  let calls = 0;
  const transient = createMidtransProductionAdapter({ serverKey: key, enabledPayments: ["qris"],
    fetchImpl: async () => ++calls === 1 ? new Response("down", { status: 503 }) : Response.json(accepted),
  });
  assert.equal((await transient.fetchTransactionStatus(orderId)).transactionStatus, "settlement");
  assert.equal(calls, 2);

  calls = 0;
  const hanging = createMidtransProductionAdapter({ serverKey: key, enabledPayments: ["qris"], timeoutMs: 20,
    fetchImpl: async () => { calls++; return new Promise(() => {}); },
  });
  const start = performance.now();
  await assert.rejects(hanging.createSnapTransaction(backendOrder), /Midtrans could not be reached/);
  assert.equal(calls, 1);
  await assert.rejects(hanging.fetchTransactionStatus(orderId), /Midtrans could not be reached/);
  assert.equal(calls, 3);
  assert.ok(performance.now() - start < 1_000);

  const provider = (reply) => createMidtransProductionAdapter({ serverKey: key, enabledPayments: ["qris"],
    fetchImpl: async () => Response.json(reply),
  });
  await assert.rejects(provider({ token: "fixture", redirect_url: "https://app.sandbox.midtrans.com/snap/v2/vtweb/fixture" })
    .createSnapTransaction(backendOrder), /Invalid Midtrans checkout origin/);
  await assert.rejects(provider({ ...accepted, order_id: "KRP-" + "b".repeat(32) }).fetchTransactionStatus(orderId), /Invalid Midtrans status/);
  await assert.rejects(provider({ ...accepted, gross_amount: "3.50" }).fetchTransactionStatus(orderId), /Invalid Midtrans status/);
  for (const transaction_status of ["partial_refund", "refund", "partial_chargeback", "chargeback"]) {
    assert.equal((await provider({ ...accepted, transaction_status }).fetchTransactionStatus(orderId)).transactionStatus, transaction_status);
  }
  assert.equal((await provider({ ...accepted, currency: undefined }).fetchTransactionStatus(orderId)).currency, "");
});

test("production payments default to disabled and require an isolated exact-product approval configuration", () => {
  const publicEnv = {
    KELANA_ENV: "public", KELANA_DATABASE_PATH: join(tmpdir(), "midtrans-production-fixture.sqlite"),
    KELANA_PUBLIC_ORIGIN: "https://payments.example.test", KELANA_TRUSTED_PROXY_IP: "127.0.0.1",
    EMAIL_API_KEY: "synthetic-email-token", EMAIL_FROM: "game@example.test",
  };
  const approved = {
    MIDTRANS_PRODUCTION_ENABLED: "true", MIDTRANS_PRODUCTION_SERVER_KEY: key,
    MIDTRANS_PRODUCTION_MERCHANT_REFERENCE: "fixture-merchant-approval",
    MIDTRANS_PRODUCTION_PAYMENT_METHODS: "qris", MIDTRANS_PRODUCTION_PRODUCTS: JSON.stringify([product]),
  };
  assert.equal(readRuntimeConfig(publicEnv).productionMidtrans, undefined);
  assert.deepEqual(readRuntimeConfig({ ...publicEnv, ...approved }).productionMidtrans.products, [product]);
  for (const [name, value] of [
    ["MIDTRANS_PRODUCTION_SERVER_KEY", "SB-Mid-server-fixture"], ["MIDTRANS_PRODUCTION_MERCHANT_REFERENCE", ""],
    ["MIDTRANS_PRODUCTION_PAYMENT_METHODS", ""], ["MIDTRANS_PRODUCTION_PRODUCTS", JSON.stringify([product, product])],
  ]) {
    assert.throws(() => readRuntimeConfig({ ...publicEnv, ...approved, [name]: value }), (error) => {
      assert.match(error.message, new RegExp(name));
      assert.ok(!error.message.includes(key));
      return true;
    });
  }
  assert.throws(() => readRuntimeConfig({ KELANA_ENV: "test", ...approved }), /MIDTRANS_PRODUCTION_ENABLED/);
  assert.throws(() => readRuntimeConfig({ KELANA_ENV: "staging", KELANA_STAGING_MIDTRANS_PRODUCTION_ENABLED: "1" }), /MIDTRANS_PRODUCTION_ENABLED/);
});
