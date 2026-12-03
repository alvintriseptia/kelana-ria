import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { request as httpRequest } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { createHttpEmailOtpAdapter, createSoloServer, rulebookStore } from "../dist/index.js";
import { authStore } from "../dist/auth-store.js";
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

const startTime = 1_800_000_000_000;
const creatorProduct = { ...product, packId: "fixture-creator-seek", version: 1 };
const priceMismatchProduct = { ...product, packId: "fixture-unapproved-price", version: 1 };
const origin = "https://payments.example.test";
const catalogPath = "/api/rulebooks/catalog";
const callbackPath = "/api/rulebooks/midtrans-production-notification";
const operatorPath = "/api/rulebooks/admin/payments";
const operatorName = "fixture-payment-operator";

function seedPaymentFixtures(path) {
  const auth = authStore(path);
  const otp = auth.requestOtp({ email: "merchant@example.test", ipKey: "fixture-merchant", now: startTime });
  assert.equal(otp.ok, true);
  const seller = auth.verifyOtp({ challengeId: otp.challengeId, code: otp.code, now: startTime });
  assert.equal(seller.ok, true);
  auth.close();
  const store = rulebookStore(path);
  const products = [product, creatorProduct, priceMismatchProduct];
  const records = products.map(({ packId, priceIdr }) => {
    const creator = packId === creatorProduct.packId ? "user:fixture-creator" : `user:${seller.user.userId}`;
    const result = store.cloneOfficialTemplate("official-jakarta-compact-seek", creator, {
      packId, title: "Synthetic production checkout", byline: "Fixture", priceIdr,
    }, startTime);
    assert.equal(result.ok, true);
    return result.record;
  });
  store.close();
  const db = new DatabaseSync(path);
  const save = db.prepare("UPDATE rulebook_versions SET status = ?, payload = ?, version = ? WHERE pack_id = ?");
  try {
    for (const [index, record] of records.entries()) {
      const { version } = products[index];
      record.version = version;
      record.status = "published";
      record.publishedAt = startTime;
      record.pack.meta.version = version;
      if (record.packId === priceMismatchProduct.packId) record.pack.meta.priceIdr++;
      save.run(record.status, JSON.stringify(record), version, record.packId);
    }
  } finally {
    db.close();
  }
  return { merchantReference: "fixture-merchant", sellerAccountId: seller.user.userId, products };
}

function checkoutFixture(t) {
  const folder = mkdtempSync(join(tmpdir(), "kelana-payment-fixture-"));
  const path = join(folder, "payment.sqlite");
  const policy = seedPaymentFixtures(path);
  const clock = { now: startTime };
  const status = new Map();
  const snapOrders = [];
  const statusRequests = [];
  let url;
  let server;
  let deliveredCode;
  const midtrans = createMidtransProductionAdapter({ serverKey: key, enabledPayments: ["qris"],
    fetchImpl: async (endpoint, init) => {
      if (init.method === "POST") {
        const { order_id, gross_amount } = JSON.parse(init.body).transaction_details;
        snapOrders.push(order_id);
        assert.equal(gross_amount, product.priceIdr);
        return Response.json({ token: "fixture-token", redirect_url: snapOrigin + "/snap/v2/vtweb/fixture-token" });
      }
      const orderId = new URL(endpoint).pathname.split("/")[2];
      statusRequests.push(orderId);
      const result = status.get(orderId);
      if (typeof result === "function") return result();
      return Response.json({ ...accepted, order_id: orderId, transaction_status: "pending", ...result });
    },
  });
  async function stop() {
    if (server) await new Promise(resolve => server.close(resolve));
    server = undefined;
  }
  t.after(async () => {
    await stop();
    rmSync(folder, { recursive: true, force: true });
  });
  return {
    clock, status, snapOrders, statusRequests, policy, stop,
    async start(approval = policy) {
      const { proxy } = readRuntimeConfig({
        KELANA_ENV: "public", KELANA_DATABASE_PATH: path, KELANA_PUBLIC_ORIGIN: origin,
        KELANA_TRUSTED_PROXY_IP: "127.0.0.1", EMAIL_API_KEY: "fixture", EMAIL_FROM: "game@example.test",
      });
      const emailAdapter = createHttpEmailOtpAdapter({ apiKey: "fixture", fromEmail: "game@example.test",
        fetchImpl: async (_endpoint, init) => {
          deliveredCode = JSON.parse(init.body).text.match(/\b\d{6}\b/)?.[0];
          return Response.json({ id: "fixture-email" });
        },
      });
      server = createSoloServer({ runtimeMode: "public", httpsProxy: proxy, secureCookie: true, databasePath: path,
        now: () => clock.now, emailAdapter, adminEmails: [`${operatorName}@example.test`],
        ...(approval && { midtrans, productionPayments: approval }),
      });
      await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
      url = `http://127.0.0.1:${server.address().port}`;
    },
    call(path, body, cookie) {
      return new Promise((resolve, reject) => {
        const request = httpRequest(url + path, {
          method: body ? "POST" : "GET",
          headers: { Host: "payments.example.test", "X-Forwarded-Proto": "https", Origin: origin,
            ...(body && { "Content-Type": "application/json" }), ...(cookie && { Cookie: cookie }) },
        }, response => {
          const chunks = [];
          response.on("data", chunk => chunks.push(chunk));
          response.on("error", reject);
          response.on("end", () => resolve({ status: response.statusCode, headers: response.headers,
            body: JSON.parse(Buffer.concat(chunks).toString()) }));
        });
        request.on("error", reject);
        request.end(body && JSON.stringify(body));
      });
    },
    async signIn(name) {
      const issued = await this.call("/api/auth/request-otp", { email: `${name}@example.test` });
      assert.equal(issued.status, 200);
      assert.equal(issued.body.sandboxCode, undefined);
      const verified = await this.call("/api/auth/verify-otp", { challengeId: issued.body.challengeId, code: deliveredCode, displayName: name });
      assert.equal(verified.status, 200);
      return verified.headers["set-cookie"][0].split(";")[0];
    },
    checkout(type, requestId, cookie, overrides = {}) {
      return this.call(catalogPath, { type, edition: product.packId, version: product.version, mode: "group", requestId, ...overrides }, cookie);
    },
    paymentRows() {
      const db = new DatabaseSync(path, { readOnly: true });
      try {
        const counts = ["rulebook_entitlements", "rulebook_earnings", "rulebook_passes"].map(table =>
          db.prepare(`SELECT count(*) AS count FROM ${table}`).get().count);
        const exceptions = db.prepare("SELECT order_id, reason, provider_status, observed_at FROM rulebook_payment_exceptions ORDER BY observed_at, reason, provider_status").all();
        return { counts, exceptions };
      } finally {
        db.close();
      }
    },
  };
}

function notification(orderId, overrides = {}) {
  const payload = { ...accepted, order_id: orderId, ...overrides };
  return { ...payload, signature_key: signMidtransNotification({ orderId: payload.order_id,
    statusCode: payload.status_code, grossAmount: payload.gross_amount, serverKey: key }) };
}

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
    MIDTRANS_PRODUCTION_SELLER_ACCOUNT_ID: "usr_" + "a".repeat(24),
    MIDTRANS_PRODUCTION_PAYMENT_METHODS: "qris", MIDTRANS_PRODUCTION_PRODUCTS: JSON.stringify([product]),
  };
  assert.equal(readRuntimeConfig(publicEnv).productionMidtrans, undefined);
  assert.deepEqual(readRuntimeConfig({ ...publicEnv, ...approved }).productionMidtrans.products, [product]);
  for (const [name, value] of [
    ["MIDTRANS_PRODUCTION_SERVER_KEY", "SB-Mid-server-fixture"], ["MIDTRANS_PRODUCTION_MERCHANT_REFERENCE", ""],
    ["MIDTRANS_PRODUCTION_SELLER_ACCOUNT_ID", "not-an-account"],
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

test("public production checkout fulfills one account purchase from exact approved provider status", async t => {
  const fixture = checkoutFixture(t);
  await fixture.start();
  const buyer = await fixture.signIn("fixture-buyer");
  const other = await fixture.signIn("fixture-other");
  const attempt = "fixture-purchase-0001";
  const checkout = (type, overrides) => fixture.checkout(type, attempt, buyer, overrides);
  const catalog = await fixture.call(catalogPath);
  assert.deepEqual(catalog.body.productionCheckout, [{ packId: product.packId, version: product.version }]);
  assert.equal(catalog.body.allowSandboxCheckout, false);
  assert.equal((await fixture.checkout("buy", attempt)).status, 401);
  for (const overrides of [
    { edition: creatorProduct.packId, version: creatorProduct.version },
    { edition: priceMismatchProduct.packId, version: priceMismatchProduct.version },
    { version: product.version + 1 }, { edition: "rediscover-blok-m", version: 1 },
  ]) assert.equal((await checkout("buy", overrides)).status, 400);
  assert.equal(fixture.snapOrders.length, 0);
  assert.equal((await checkout("play")).body.error, "payment-required");
  assert.equal((await checkout("simulate-payment")).status, 403);

  const orders = await Promise.all([checkout("buy", { priceIdr: 1, grossAmountIdr: 1, currency: "USD" }), checkout("buy")]);
  assert.deepEqual(orders.map(result => result.status), [200, 200]);
  const { order } = orders[0].body;
  assert.match(order.orderId, /^KRP-[a-f0-9]{32}$/);
  assert.equal(order.grossAmountIdr, 30_000);
  assert.equal(order.sandbox, false);
  assert.equal(order.paymentMode, "midtrans-production");
  assert.deepEqual(orders[1].body.order, order);
  assert.deepEqual(fixture.snapOrders, [order.orderId]);
  assert.equal((await fixture.checkout("buy", "fixture-purchase-0002", buyer)).body.error, "payment-pending");
  assert.equal((await fixture.checkout("check-payment", attempt, other)).status, 404);
  assert.equal((await fixture.call("/api/rulebooks/midtrans-notification", notification(order.orderId))).status, 403);
  for (const payload of [
    { ...notification(order.orderId), signature_key: "invalid" },
    notification(order.orderId, { gross_amount: "1.00" }),
    notification(order.orderId, { currency: "USD" }),
    notification("KRB-sandbox-order"),
  ]) assert.equal((await fixture.call(callbackPath, payload)).status, 400);
  assert.equal(fixture.statusRequests.length, 0);

  assert.deepEqual((await fixture.call(callbackPath, notification(order.orderId))).body, { ok: true });
  assert.equal((await checkout("check-payment")).body.error, "payment-pending");
  fixture.status.set(order.orderId, { transaction_status: "capture", fraud_status: "challenge" });
  assert.equal((await checkout("check-payment")).body.error, "payment-review");
  fixture.status.set(order.orderId, { transaction_status: "settlement", status_code: "201" });
  assert.equal((await checkout("check-payment")).body.error, "payment-review");
  fixture.status.set(order.orderId, { transaction_status: "settlement", currency: undefined });
  assert.equal((await checkout("check-payment")).body.error, "amount-or-currency-mismatch");
  assert.deepEqual(fixture.paymentRows().counts, [0, 0, 0]);

  fixture.clock.now = order.expiresAt - 1;
  fixture.status.set(order.orderId, { transaction_status: "capture", fraud_status: "accept" });
  const settled = await Promise.all([
    fixture.call(callbackPath, notification(order.orderId, { transaction_status: "pending" })),
    checkout("check-payment"), fixture.call(callbackPath, notification(order.orderId)),
  ]);
  assert.deepEqual(settled.map(result => result.status), [200, 200, 200]);
  assert.deepEqual(settled[0].body, { ok: true });
  assert.equal(settled[1].body.order.settledAt, order.expiresAt - 1);
  assert.equal(settled[1].body.order.snapRedirectUrl, undefined);
  assert.ok(settled[1].body.pass.roomCode);
  assert.deepEqual(fixture.paymentRows().counts, [1, 1, 1]);
  assert.deepEqual((await fixture.call(catalogPath, undefined, buyer)).body.ownedPackIds, [product.packId]);
  assert.deepEqual((await fixture.call(catalogPath, undefined, other)).body.ownedPackIds, []);

  await fixture.stop();
  await fixture.start();
  fixture.clock.now = order.expiresAt;
  assert.equal((await checkout("check-payment")).body.duplicate, true);
  for (const transaction_status of ["partial_refund", "chargeback"]) {
    fixture.status.set(order.orderId, { transaction_status });
    assert.equal((await checkout("check-payment")).body.error, "payment-reconciliation-required");
    assert.deepEqual((await fixture.call(callbackPath, notification(order.orderId))).body, { ok: true });
  }
  const rows = fixture.paymentRows();
  assert.deepEqual(rows.counts, [1, 1, 1]);
  assert.deepEqual(rows.exceptions.map(row => [row.reason, row.provider_status]), [
    ["amount-or-currency-mismatch", "settlement"], ["provider-reversal", "chargeback"], ["provider-reversal", "partial_refund"],
  ]);
  assert.deepEqual((await fixture.call(catalogPath, undefined, buyer)).body.ownedPackIds, [product.packId]);
});

test("a verification crossing the expiry boundary survives restart as one operator exception", { timeout: 10_000 }, async t => {
  const fixture = checkoutFixture(t);
  await fixture.start();
  const buyer = await fixture.signIn("fixture-expiry-buyer");
  const attempt = "fixture-expiry-0001";
  const { body: { order } } = await fixture.checkout("buy", attempt, buyer);
  fixture.clock.now = order.expiresAt - 1;
  const requestsBeforeOutage = fixture.statusRequests.length;
  fixture.status.set(order.orderId, () => new Response("synthetic outage", { status: 503 }));
  assert.equal((await fixture.call(callbackPath, notification(order.orderId))).status, 503);
  assert.equal(fixture.statusRequests.length, requestsBeforeOutage + 2);
  assert.deepEqual(fixture.paymentRows().counts, [0, 0, 0]);

  let releaseStatus;
  let statusStarted;
  const started = new Promise(resolve => { statusStarted = resolve; });
  fixture.status.set(order.orderId, () => new Promise(resolve => {
    releaseStatus = resolve;
    statusStarted();
  }));
  const pending = fixture.checkout("check-payment", attempt, buyer);
  await started;
  fixture.clock.now = order.expiresAt;
  releaseStatus(Response.json({ ...accepted, order_id: order.orderId, settlement_time: "2027-01-01 00:00:00" }));
  assert.equal((await pending).body.error, "payment-reconciliation-required");
  await fixture.stop();

  await fixture.start({ ...fixture.policy, merchantReference: "unrelated-merchant" });
  const lookups = fixture.statusRequests.length;
  assert.equal((await fixture.call(callbackPath, notification(order.orderId))).status, 400);
  assert.equal((await fixture.checkout("check-payment", attempt, buyer)).status, 404);
  assert.equal(fixture.statusRequests.length, lookups);
  await fixture.stop();

  await fixture.start();
  fixture.status.set(order.orderId, { transaction_status: "settlement" });
  assert.deepEqual((await fixture.call(callbackPath, notification(order.orderId))).body, { ok: true });
  assert.equal((await fixture.checkout("check-payment", attempt, buyer)).body.error, "payment-reconciliation-required");
  const replay = await fixture.checkout("buy", attempt, buyer);
  assert.equal(replay.body.order.status, "expired");
  assert.equal(replay.body.order.snapRedirectUrl, undefined);
  assert.deepEqual(fixture.paymentRows().counts, [0, 0, 0]);
  assert.deepEqual(fixture.paymentRows().exceptions.map(row => ({ ...row })), [{
    order_id: order.orderId, reason: "late-settlement", provider_status: "settlement", observed_at: order.expiresAt,
  }]);
  await fixture.stop();

  await fixture.start(null);
  assert.equal((await fixture.call(catalogPath)).body.productionCheckout, undefined);
  assert.equal((await fixture.call(callbackPath, notification(order.orderId))).status, 403);
  assert.equal((await fixture.checkout("check-payment", attempt, buyer)).status, 403);
});

test("verified cancellation allows a fresh checkout and reconciles contradictory later success", async t => {
  const fixture = checkoutFixture(t);
  await fixture.start();
  const buyer = await fixture.signIn("fixture-cancel-buyer");
  const attempt = "fixture-cancel-0001";
  const { body: { order } } = await fixture.checkout("buy", attempt, buyer);
  fixture.status.set(order.orderId, { transaction_status: "cancel", status_code: "202" });
  assert.equal((await fixture.checkout("check-payment", attempt, buyer)).body.error, "payment-cancel");
  assert.equal((await fixture.checkout("buy", "fixture-cancel-0002", buyer)).status, 200);
  fixture.status.set(order.orderId, { transaction_status: "settlement" });
  assert.deepEqual((await fixture.call(callbackPath, notification(order.orderId))).body, { ok: true });
  assert.equal((await fixture.checkout("check-payment", attempt, buyer)).body.error, "payment-reconciliation-required");
  assert.deepEqual(fixture.paymentRows().counts, [0, 0, 0]);
  assert.deepEqual(fixture.paymentRows().exceptions.map(row => row.reason), ["closed-order-settlement"]);
});

test("a verified reversal with missing currency keeps a pending purchase in operator reconciliation", async t => {
  const fixture = checkoutFixture(t);
  await fixture.start();
  const buyer = await fixture.signIn("fixture-reversal-buyer");
  const attempt = "fixture-reversal-0001";
  const { body: { order } } = await fixture.checkout("buy", attempt, buyer);
  fixture.status.set(order.orderId, { transaction_status: "chargeback", currency: undefined });
  assert.equal((await fixture.checkout("check-payment", attempt, buyer)).body.error, "payment-reconciliation-required");
  fixture.status.set(order.orderId, { transaction_status: "settlement" });
  assert.equal((await fixture.checkout("check-payment", attempt, buyer)).body.error, "payment-reconciliation-required");
  assert.deepEqual(fixture.paymentRows().counts, [0, 0, 0]);
  assert.deepEqual(fixture.paymentRows().exceptions.map(row => row.reason), ["amount-or-currency-mismatch", "provider-reversal"]);
});

test("the admin payment inventory and durable audit are merchant scoped, private and idempotent", { timeout: 10_000 }, async t => {
  const fixture = checkoutFixture(t);
  await fixture.start();
  const buyer = await fixture.signIn("fixture-operator-buyer");
  const admin = await fixture.signIn(operatorName);
  const purchase = "fixture-operator-purchase";
  const { body: { order } } = await fixture.checkout("buy", purchase, buyer);
  const check = (requestId, cookie = admin) => fixture.call(operatorPath, { type: "check", orderId: order.orderId, requestId }, cookie);
  assert.equal((await fixture.call(operatorPath)).status, 401);
  assert.equal((await fixture.call(operatorPath, undefined, buyer)).status, 403);
  assert.equal((await check("fixture-audit-denied", buyer)).status, 403);
  assert.equal(fixture.statusRequests.length, 0);
  const inventory = await fixture.call(operatorPath, undefined, admin);
  assert.equal(inventory.headers["cache-control"], "private, no-store");
  assert.deepEqual(inventory.body.orders.map(row => row.orderId), [order.orderId]);
  assert.doesNotMatch(JSON.stringify(inventory.body), /snapRedirectUrl|buyer|buyer_hash|roomCode|passId|Merchant/);
  assert.deepEqual((await fixture.call(`${operatorPath}?queue=exceptions`, undefined, admin)).body.orders, []);

  fixture.status.set(order.orderId, () => Response.json({ status_code: "404" }, { status: 404 }));
  assert.equal((await check("fixture-audit-unknown")).body.observation.state, "unknown");
  fixture.status.set(order.orderId, () => new Response("synthetic provider outage", { status: 503 }));
  assert.equal((await check("fixture-audit-unavail")).body.observation.state, "unavailable");
  fixture.status.delete(order.orderId);
  const replies = await Promise.all([check("fixture-audit-pending"), check("fixture-audit-pending")]);
  assert.deepEqual(replies.map(result => result.status), [200, 200]);
  assert.deepEqual(replies[0].body.observation, replies[1].body.observation);
  assert.deepEqual(replies.map(result => result.body.duplicate).sort(), [false, true]);
  assert.equal(replies[0].body.observation.state, "pending");
  assert.deepEqual(fixture.paymentRows().counts, [0, 0, 0]);

  fixture.status.set(order.orderId, { transaction_status: "settlement", gross_amount: "31000.00" });
  const disagreement = await check("fixture-audit-mismatch");
  assert.equal(disagreement.body.observation.state, "disagreement");
  assert.equal(disagreement.body.observation.providerAmountIdr, 31_000);
  fixture.clock.now = order.expiresAt - 1;
  const started = Promise.withResolvers();
  const provider = Promise.withResolvers();
  fixture.status.set(order.orderId, () => { started.resolve(); return provider.promise; });
  const late = check("fixture-audit-late");
  await started.promise;
  fixture.clock.now = order.expiresAt;
  provider.resolve(Response.json({ ...accepted, order_id: order.orderId }));
  const lateObservation = (await late).body.observation;
  assert.equal(lateObservation.state, "late");
  assert.equal(lateObservation.observedAt, order.expiresAt);
  assert.equal(lateObservation.fulfilledNow, false);
  assert.equal(fixture.paymentRows().exceptions.filter(row => row.reason === "late-settlement").length, 1);
  fixture.status.set(order.orderId, { transaction_status: "settlement" });
  assert.equal((await fixture.checkout("check-payment", purchase, buyer)).body.error, "payment-reconciliation-required");
  for (const [transaction_status, state] of [["partial_refund", "refund"], ["refund", "refund"], ["chargeback", "dispute"]]) {
    fixture.status.set(order.orderId, { transaction_status });
    assert.equal((await check(`fixture-audit-${transaction_status}`)).body.observation.state, state);
  }
  assert.deepEqual(fixture.paymentRows().counts, [0, 0, 0]);
  const detailPath = `${operatorPath}?orderId=${order.orderId}`;
  const detail = await fixture.call(detailPath, undefined, admin);
  assert.deepEqual((await fixture.call(`${operatorPath}?queue=exceptions`, undefined, admin)).body.orders.map(row => row.orderId), [order.orderId]);
  assert.deepEqual(detail.body.observations.map(observation => observation.state),
    ["unknown", "unavailable", "pending", "disagreement", "late", "refund", "refund", "dispute"]);
  assert.ok(detail.body.exceptions.some(exception => exception.reason === "late-settlement"));

  await fixture.stop();
  await fixture.start({ ...fixture.policy, merchantReference: "different-account" });
  assert.deepEqual((await fixture.call(operatorPath, undefined, admin)).body.orders, []);
  assert.equal((await fixture.call(detailPath, undefined, admin)).status, 404);
  assert.equal((await check("fixture-audit-pending")).status, 404);
  await fixture.stop();
  await fixture.start();
  const lookups = fixture.statusRequests.length;
  const replay = await check("fixture-audit-pending");
  assert.equal(replay.body.duplicate, true);
  assert.deepEqual(replay.body.observation, replies[0].body.observation);
  assert.equal(fixture.statusRequests.length, lookups);
  assert.deepEqual((await fixture.call(detailPath, undefined, admin)).body, detail.body);
  assert.deepEqual((await fixture.call(`${detailPath}&after=${disagreement.body.observation.auditId}`, undefined, admin))
    .body.observations.map(observation => observation.state), ["late", "refund", "refund", "dispute"]);
});

test("a timely operator result fulfills the buyer order once, with audit-only access for the operator", { timeout: 10_000 }, async t => {
  const fixture = checkoutFixture(t);
  await fixture.start();
  const buyer = await fixture.signIn("fixture-operator-fulfillment-buyer");
  const admin = await fixture.signIn(operatorName);
  const purchase = "fixture-fulfillment-purchase";
  const { body: { order } } = await fixture.checkout("buy", purchase, buyer);
  const check = requestId => fixture.call(operatorPath, { type: "check", orderId: order.orderId, requestId }, admin);
  const checks = [];
  const started = Promise.withResolvers();
  fixture.status.set(order.orderId, () => {
    const provider = Promise.withResolvers();
    checks.push(provider);
    if (checks.length === 2) started.resolve();
    return provider.promise;
  });
  const replayedId = "fixture-operator-reused-request";
  const first = check(replayedId);
  const retry = check(replayedId);
  await started.promise;
  checks[0].resolve(Response.json({ ...accepted, order_id: order.orderId, transaction_status: "pending" }));
  const recorded = await Promise.race([first, retry]);
  assert.equal(recorded.body.observation.state, "pending");
  checks[1].resolve(Response.json({ ...accepted, order_id: order.orderId }));
  const retries = await Promise.all([first, retry]);
  assert.deepEqual(retries.map(result => result.body.duplicate).sort(), [false, true]);
  assert.deepEqual(retries[0].body.observation, retries[1].body.observation);
  assert.deepEqual(fixture.paymentRows().counts, [0, 0, 0]);

  fixture.clock.now = order.expiresAt - 1;
  fixture.status.set(order.orderId, { transaction_status: "settlement" });
  const responses = await Promise.all([check("fixture-operator-confirm"), check("fixture-operator-confirm")]);
  assert.deepEqual(responses.map(result => result.status), [200, 200]);
  assert.deepEqual(responses.map(result => result.body.duplicate).sort(), [false, true]);
  assert.deepEqual(responses[0].body.observation, responses[1].body.observation);
  assert.equal(responses[0].body.observation.state, "settled");
  assert.equal(responses[0].body.observation.fulfilledNow, true);
  assert.doesNotMatch(JSON.stringify(responses[0].body), /roomCode|passId|entitlementId|buyer|snapRedirectUrl/);
  assert.deepEqual(fixture.paymentRows().counts, [1, 1, 1]);

  fixture.clock.now = order.expiresAt;
  const buyerReceipt = await fixture.checkout("check-payment", purchase, buyer);
  assert.equal(buyerReceipt.body.duplicate, true);
  assert.equal(buyerReceipt.body.order.settledAt, order.expiresAt - 1);
  assert.ok(buyerReceipt.body.pass.roomCode);
  assert.equal((await fixture.call(callbackPath, notification(order.orderId))).status, 200);
  assert.deepEqual((await fixture.call(catalogPath, undefined, admin)).body.ownedPackIds, []);
  const laterObservation = (await check("fixture-operator-settled")).body.observation;
  assert.equal(laterObservation.state, "settled");
  assert.equal(laterObservation.fulfilledNow, false);

  fixture.status.set(order.orderId, { transaction_status: "partial_refund" });
  const refund = (await check("fixture-operator-observe-refund")).body.observation;
  assert.equal(refund.state, "refund");
  assert.equal(refund.fulfilledNow, false);
  assert.deepEqual((await fixture.call(catalogPath, undefined, buyer)).body.ownedPackIds, [product.packId]);
  assert.deepEqual(fixture.paymentRows().counts, [1, 1, 1]);
});

test("revoking the operator session during status lookup prevents fulfillment", { timeout: 10_000 }, async t => {
  const fixture = checkoutFixture(t);
  await fixture.start();
  const buyer = await fixture.signIn("fixture-revoked-operator-buyer");
  const admin = await fixture.signIn(operatorName);
  const purchase = "fixture-revoked-operator-purchase";
  const { body: { order } } = await fixture.checkout("buy", purchase, buyer);
  const started = Promise.withResolvers();
  const provider = Promise.withResolvers();
  fixture.status.set(order.orderId, () => { started.resolve(); return provider.promise; });
  const pending = fixture.call(operatorPath, { type: "check", orderId: order.orderId, requestId: "fixture-revoked-operator-check" }, admin);
  await started.promise;
  assert.equal((await fixture.call("/api/auth/logout", {}, admin)).status, 200);
  provider.resolve(Response.json({ ...accepted, order_id: order.orderId }));
  assert.equal((await pending).status, 403);
  assert.deepEqual(fixture.paymentRows().counts, [0, 0, 0]);
  assert.deepEqual(fixture.paymentRows().exceptions, []);
});

test("daily reconciliation compares approved merchant receipts with redacted MAP amounts and exact fees", async t => {
  const fixture = checkoutFixture(t);
  await fixture.start();
  const buyer = await fixture.signIn("fixture-report-buyer");
  const admin = await fixture.signIn(operatorName);
  const purchase = "fixture-report-purchase";
  const { body: { order } } = await fixture.checkout("buy", purchase, buyer);
  fixture.status.set(order.orderId, { transaction_status: "settlement" });
  assert.equal((await fixture.checkout("check-payment", purchase, buyer)).status, 200);
  const day = new Date(fixture.clock.now + 7 * 60 * 60_000).toISOString().slice(0, 10);
  const record = { orderId: order.orderId, grossAmountIdr: 30_000, providerFeeIdr: "210.25" };
  const providerOnly = { orderId: `KRP-${"b".repeat(32)}`, grossAmountIdr: 50_000, providerFeeIdr: "1.1" };
  const submit = (records, date = day, cookie = admin) => fixture.call(operatorPath, { type: "daily-report", day: date, records }, cookie);
  assert.equal((await submit([record], day, buyer)).status, 403);
  const matched = await submit([record]);
  assert.deepEqual(matched.body, { day, timeZone: "Asia/Jakarta", source: "operator-supplied-midtrans-map",
    local: { count: 1, grossIdr: "30000" }, provider: { count: 1, grossIdr: "30000", feeIdr: "210.25" }, mismatches: [] });
  const discrepancies = await submit([{ ...record, grossAmountIdr: 31_000 }, providerOnly]);
  assert.equal(discrepancies.body.provider.feeIdr, "211.35");
  assert.deepEqual(discrepancies.body.mismatches.map(row => row.reason), ["gross-mismatch", "missing-local-receipt"]);
  assert.deepEqual((await submit([])).body.mismatches.map(row => row.reason), ["missing-provider-record"]);
  assert.deepEqual((await submit([record], "2027-01-16")).body.mismatches.map(row => row.reason), ["confirmation-outside-day"]);
  for (const records of [[record, record], [{ ...record, providerFeeIdr: "1.234" }], [{ ...record, buyerEmail: "private@example.test" }]]) {
    assert.equal((await submit(records)).status, 400);
  }
  assert.equal((await submit([], "2027-02-31")).status, 400);
  assert.deepEqual(fixture.paymentRows().counts, [1, 1, 1]);
  assert.deepEqual(fixture.paymentRows().exceptions, []);
});
