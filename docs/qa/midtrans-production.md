# Midtrans production checkout

Production checkout is disabled by default. [Production approvals and live evidence are tracked in #376](https://github.com/alvintriseptia/kelana-ria/issues/376). Fixture coverage uses injected responses with synthetic credentials and never contacts Midtrans. Public Claim admission remains denied.

## Configuration

| Variable | Value |
| --- | --- |
| `MIDTRANS_PRODUCTION_ENABLED` | `1` in the approved public runtime. Omit or use `0` to disable checkout. |
| `MIDTRANS_PRODUCTION_SERVER_KEY` | Store the production `Mid-server-…` key in the runtime secret store. |
| `MIDTRANS_PRODUCTION_MERCHANT_REFERENCE` | Stable identifier for the approved merchant account. Keep it stable through key rotation so existing orders remain in scope. |
| `MIDTRANS_PRODUCTION_SELLER_ACCOUNT_ID` | Existing verified Kelana Ria account controlled by the approved merchant. The account must own each approved edition. |
| `MIDTRANS_PRODUCTION_PAYMENT_METHODS` | Comma-delimited Snap method identifiers approved for that account. |
| `MIDTRANS_PRODUCTION_PRODUCTS` | JSON array of exact `{ "packId", "version", "priceIdr" }` records. Products must be published Hide & Seek editions outside community publishing. Official packs remain free. |

Use the public HTTPS notification endpoint `/api/rulebooks/midtrans-production-notification`. Production uses `app.midtrans.com` for Snap and `api.midtrans.com` for transaction status. Sandbox callbacks, order IDs and credentials remain isolated. The adapter bounds each provider request to two seconds and retries a transient status lookup once. An uncertain Snap creation leaves a durable order reservation for status recovery. The application never automatically submits a second creation request for that order.

## Fulfillment and exceptions

The signed-in account can check an order from the catalog after returning from Snap. Browser return and signed notification data cannot grant access on their own. The server checks the merchant scope, order identity, current product approval, exact amount and explicit IDR currency from authoritative provider status. An accepted status can create one receipt, entitlement, room pass and gross earnings record in a single transaction. Operator-owned products record zero creator share and platform fee in this slice.

The [approved #369 decision](https://github.com/alvintriseptia/kelana-ria/issues/369#issuecomment-7367415696) uses the time the application confirms authoritative status. At or after the local 15-minute checkout expiry, verified settlement goes to operator reconciliation even when Midtrans processed the charge earlier. Verified reversals, settlement after a closed order, product eligibility changes, duplicate purchases, and amount or currency discrepancies can also generate durable exceptions. Existing receipts and entitlements survive an exception. Exception records contain order ID, reason, provider status and first observation time. [Operator tooling is tracked in #370](https://github.com/alvintriseptia/kelana-ria/issues/370).

When validating the approved channels under #376, confirm that the status response explicitly returns `currency: "IDR"` and supplies the status and fraud fields used by the integration. Missing or non-IDR status currency prevents automatic fulfillment. Verify order-ID status lookup for each approved channel. Midtrans documents channels where transaction-ID lookup is required. Record the endpoint shape and result with credentials and customer data removed. [Provider lookup requirements](https://docs.midtrans.com/reference/get-transaction-status) · [Operator reconciliation](payment-reconciliation.md)

Provider references [Snap integration](https://docs.midtrans.com/docs/snap-snap-integration-guide), [transaction status API](https://docs.midtrans.com/reference/get-transaction-status), [HTTP notifications](https://docs.midtrans.com/reference/handle-notifications), and [status meanings](https://docs.midtrans.com/reference/transaction-status).
