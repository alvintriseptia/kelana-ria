# Midtrans operator reconciliation

Use the account already assigned the Kelana Ria admin role and the merchant account approved for production payments. The API uses the existing signed-in admin session and scopes every result to the configured production merchant. The routes are available when the production adapter is configured. Status observations and comparison reports exclude buyer details, room codes, Snap links and provider credentials. [Production checkout](midtrans-production.md)

## Review an order

In an authenticated same-origin session, use `GET /api/rulebooks/admin/payments` for the order inventory. Add `?queue=exceptions` to find orders with an exception or an operator observation that needs follow-up. The queue includes earlier findings so a later status cannot erase them. Open one order with `GET /api/rulebooks/admin/payments?orderId=ORDER_ID` to see the local summary, exceptions and status history. Pass the response's `next` value as `after` to continue through either the inventory or the audit history.

Request an authoritative status observation with `POST /api/rulebooks/admin/payments`. Supply `type: "check"`, the order ID and a new `requestId` such as `crypto.randomUUID()`. Retrying with the same request ID returns the stored observation. Start a new observation after a provider outage or when you expect the status to have changed. `unknown` means Midtrans returned no matching resource, which can happen while a customer is still in Snap. `unavailable` indicates a failed lookup or an unusable response. Keep the order reference and the observation time with the case. [Midtrans status lookup](https://docs.midtrans.com/docs/get-status-api-requests)

A check that first verifies an eligible payment before checkout expiry fulfills the buyer's order under the usual rules. The audit marks when the check created the receipt and access. A check that first verifies settlement at or after expiry records a late exception without granting access. [Owner approval](https://github.com/alvintriseptia/kelana-ria/issues/370#issuecomment-7368362506)

For a buyer report, ask the buyer privately for the order reference from their signed-in checkout. Have them use their original verified email account and check the order or owned edition in the catalog. An order reference or screenshot alone does not establish account ownership. If you cannot verify the account through an approved support channel, leave the order in reconciliation and escalate it to the merchant owner. Confirm payment status from the provider independently of the customer's account evidence. The merchant approval must identify the operator and the verified support channel. [Merchant and support approval #376](https://github.com/alvintriseptia/kelana-ria/issues/376)

## Compare daily settlement amounts and fees

In the Midtrans Merchant Administration Portal, select the configured production account and export transactions for the settlement date. Use the permitted order ID and gross IDR columns and the actual provider fee from the merchant's transaction or payout report. Reconcile the fee definition against the account's approved channels before live use. Use the same Jakarta calendar date for both reports. [Settlement-date export](https://docs.midtrans.com/docs/how-to-download-transaction-reports-from-map) · [Midtrans fee evidence](https://docs.midtrans.com/docs/how-to-download-payout-report)

Normalize the eligible settled payment rows locally to the three fields in this example. Fees are decimal IDR strings with up to two decimal places. Include zero only when the provider evidence reports zero. The comparison uses up to 1,000 records per day and does not retain the report input or create receipts. Use the posted report to investigate gross discrepancies, records missing on either side, and confirmations recorded on a different day. The local total uses the application's receipt time. A late confirmation can produce a timing difference even when the provider credited the payment. Provider fees remain distinct from the platform fee and creator share stored with a pack order.

```js
await fetch("/api/rulebooks/admin/payments", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    type: "daily-report",
    day: "2026-12-03",
    records: [{
      orderId: "KRP-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      grossAmountIdr: 30000,
      providerFeeIdr: "210.25",
    }],
  }),
}).then(response => response.json());
```

## Policy proposal for commercial approval

| Situation | Proposed operator handling |
| --- | --- |
| Pending, cancelled or unknown | Confirm the current status and whether any charge exists. If an authorized pre-settlement cancellation is appropriate, confirm that the method supports it in the merchant portal. Use a fresh status lookup after any approved external action. |
| Duplicate charge, verified late charge or paid access the merchant cannot supply | Consider refund eligibility only after confirming the payer account, provider state, order amount, currency, method and applicable merchant terms. Escalate to the owner for the authorized amount and whether a partial or full refund is appropriate. |
| Partial refund, refund or dispute | Confirm the status through Midtrans and retain the original receipt. Refer entitlement decisions and dispute responses to the owner. |
| Support and cadence | Review the queue and settlement comparison each business day during the commercial pilot. Propose acknowledging verified support requests within one business day. Confirm an accountable contact, response target and escalation channel before launch. |

Midtrans documents dashboard and API cancellation for applicable pending, authorized or captured states, and method-dependent refund support after settlement. Any approved financial action belongs in the authorized merchant workflow under #376. Refund and dispute operations in the app are limited to verification, audit, and comparison. Creator monetization approval remains in #378. [Midtrans dashboard operations](https://docs.midtrans.com/docs/transactions-page-reporting-operations) · [Midtrans refund API](https://docs.midtrans.com/reference/refund-transaction) · [Commercial policy #376](https://github.com/alvintriseptia/kelana-ria/issues/376) · [Creator monetization #378](https://github.com/alvintriseptia/kelana-ria/issues/378)
