# Transactional email OTP readiness

Kelana Ria uses the same email request and verification flow for signup and sign-in. The public request response has the same shape for new and existing accounts. A user gets the existing account only after proving access to its mailbox. Sign-in preserves owned packs, private drafts and historical activity. Role changes are read from the current user record for each authorized operation. Sign-out revokes that session server-side. Hosting behind the trusted HTTPS proxy requires Secure, HttpOnly, SameSite=Lax cookies scoped to `/api`. Auth responses use `no-store`.

## Send and retry behavior

- A six-digit code is valid for ten minutes from creation and can verify once. Five incorrect submissions lock that challenge.
- Each account address and client source has five outbound attempts per rolling 15 minutes. This includes delivery failures. Both limits survive restart in SQLite. A pending or accepted send starts the existing 60-second resend cooldown. A failed send allows an immediate retry if there is rolling allowance available. Expired attempts are pruned on a later send after the window ends.
- A transactional send has up to five seconds for the provider and receipt. The adapter validates a bounded JSON receipt with a message ID and blocks redirects. It uses the challenge identifier as the provider idempotency key and makes one outbound attempt. Failed, pending and expired challenges cannot grant a session. Timeout or failure gives the same Indonesian recovery message and leaves the email address entered in the form. A provider receipt indicates acceptance for delivery. Check inbox arrival separately.
- Public requires a transactional adapter. Only an explicitly enabled recorded sandbox shows a code in the response. Telemetry keeps the latest 128 events in process and records mode, outcome, HTTP status and time. It omits full email, domain, recipient hash, OTP, login challenge, provider message ID, provider response, and credentials.

## Owner inbox exercise

1. Confirm with the owner that the staging sender/domain, isolated database, HTTPS proxy, approved test recipients and provider budget are available. Store a sending-only API key scoped to the verified domain. Use staging's `KELANA_STAGING_EMAIL_API_KEY` and `KELANA_STAGING_EMAIL_FROM`. Confirm the sender is on the verified domain and capture the provider dashboard verification state without account identifiers or credentials. [Verified domains](https://resend.com/docs/dashboard/domains/introduction) · [Send API and receipt](https://resend.com/docs/api-reference/emails/send-email)
2. Publish the provider's specified SPF or return-path records and DKIM records for the sending domain. Review existing records before editing DNS. Check the owner's DMARC policy and alignment with the visible From address. Confirm delivery headers show the expected authentication results through a consenting test inbox. Preserve the operator's current DMARC policy unless the domain owner approves a change. [Domain verification](https://resend.com/docs/dashboard/domains/introduction)
3. Run one approved signup and a sign-in to the same account from a second browser. Measure the time to acceptance and inbox arrival separately. Verify sender name, Indonesian message, accessible six-digit entry, expiry, resend within the documented allowance, and sign-out. Confirm there is no returned test code. On an isolated fixture run, inject a rejected or stalled receipt and exercise the retry message. Use the existing admin flow to verify grant, revocation and account isolation with disposable accounts.
4. Record the application revision, provider mode, date, tested client profiles, number of attempts, acceptance and delivery counts, delay ranges, DNS verification state and any observed failure. Keep mailbox addresses, message bodies, headers containing personal data, codes and credentials out of shared evidence. Stop provider sends by disabling the staging email key or stopping the test instance if delivery is unexpected. Public stays behind its own release gate. [Owner provisioning #373](https://github.com/alvintriseptia/kelana-ria/issues/373) · [Staging acceptance #374](https://github.com/alvintriseptia/kelana-ria/issues/374)

## Fixture verification

```sh
npm run build
node --test apps/api/test/auth-otp.test.mjs apps/api/test/admin-review.test.mjs apps/api/test/runtime-config.test.mjs
npm run qa:player-errors --workspace @kelana-ria/web
```

The synthetic delivery and recovery tests use local HTTP and recorded providers. They cover timeouts, malformed or oversized receipts, rate limits across restart, expiry, successful same-account recovery, authorization, Secure cookie issuance and revocation. No DNS change or live inbox run is part of this engineering slice.
