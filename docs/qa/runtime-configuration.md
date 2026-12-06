# Runtime profiles and sandbox isolation

The Node API entry point reads `KELANA_ENV` once at startup. Configuration errors report variable names. The server validates configuration before opening the database or binding a listener.

| Profile | Bind, data and feature contract |
| --- | --- |
| `local` | Default, with a loopback bind and existing local SQLite path. Explicit QA flags enable the relevant tools. `NODE_ENV=development` retains the local simulated-location and OTP defaults. |
| `test` | Explicit test profile or `NODE_ENV=test`. Supports deterministic flags and disposable data. Use `KELANA_DATABASE_PATH=:memory:` for command-line tests that need no persistence. |
| `staging` | Requires an absolute `KELANA_STAGING_DATABASE_PATH`. Use a new staging database in a staging-only volume. The process records the database role and enforces it on restart. Jakarta Edition and Rediscover Blok M are playable from the catalog on startup. Serving through HTTPS uses the proxy configuration below. A stage without that configuration binds to loopback. |
| `public` | Requires absolute `KELANA_DATABASE_PATH`, HTTPS origin, a trusted proxy address, and transactional email settings. `production` is a compatibility alias. `NODE_ENV=production` selects public if the application profile is absent. |

## HTTPS and data

For public mode set `KELANA_PUBLIC_ORIGIN` to the exact origin and `KELANA_TRUSTED_PROXY_IP` to the application's immediate TCP proxy peer. The proxy terminates TLS, forwards the canonical `Host`, and overwrites `X-Forwarded-Proto` with the verified protocol. Requests require the configured peer, host and `https` value. Any browser Origin header must match. Health probes use the same proxy path. Keep the upstream listener on a private interface. HTTPS profiles set Secure cookies automatically.

For OTP throttling, the trusted proxy overwrites `X-Forwarded-For` with the single verified client IP. If there is an upstream CDN, configure the proxy to verify that peer before deriving the client IP. Ignore inbound forwarding headers from direct clients. Missing or invalid client IP metadata uses the TCP peer's shared limit. See the [email OTP runbook](transactional-email-otp.md).

Provision separate database directories for staging and public. Both profiles claim the database role at startup. Staging rejects an unmarked database with existing tables. Use a fresh staging database when first adopting the profile. Public can adopt an existing unmarked production database at its explicit path. The role marker guards operator mistakes across restart and applies to hosted official seeding. Keep database and provider credentials in each environment's secret store.

## Providers

Public requires `EMAIL_API_KEY` and `EMAIL_FROM`. Hosted URL overrides require HTTPS and exclude user information, query strings and fragments. Cloudflare needs both `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN` when enabled. Optional provider fields include `EMAIL_API_BASE_URL`, `CLOUDFLARE_AI_MODEL`, `CLOUDFLARE_AI_BASE_URL`, `GEOAPIFY_API_KEY`, `GEOAPIFY_MAPS_BASE_URL`, `GEOAPIFY_ROUTING_BASE_URL`, `OVERPASS_API_URL` and `NOMINATIM_API_URL`.

Hosted Studio uses templates until the operator supplies `STUDIO_AI_ENABLED=1` and explicit attempt and concurrency caps. Staging prefixes those settings and the Cloudflare credentials with `KELANA_STAGING_`. See the [Studio AI budget and evaluation procedure](studio-ai-evaluation.md).

Geoapify assets and route preparation share `GEOAPIFY_DAILY_CREDIT_LIMIT` on the configured database. Set it to `0` for offline operation. Hosted Overpass and Nominatim require configured endpoints approved for curation. See the [map provider and outage procedure](map-provider-boundary.md).

Private operational metrics are off by default. For an authorized scraper set `KELANA_OPS_METRICS_TOKEN` or the staging-only `KELANA_STAGING_OPS_METRICS_TOKEN` in the secret store. See the [monitoring and capacity runbook](operational-monitoring.md).

## Official Edition Manager and Studio Playtest

Set `OFFICIAL_EDITION_EMAIL` to a single email address to designate the Official Edition Manager account across `local`, `test`, `staging`, and `public` profiles. The server rejects comma-separated lists or malformed email values at startup and provides no default when unset. That account signs in through the standard Email OTP flow and manages official Hide & Seek and Claim the City editions in Creator Studio (authoring, versioning, direct publish/pause/resume, and private Studio Playtests).

Hide & Seek QA controls are never exposed in the public player catalog or public player lobby (`create-free-room` and `create-owned-room` reject `qa: true` in all profiles). Authenticated creators and the Official Edition Manager can run isolated Studio Playtest rooms — Hide & Seek (`Uji Meja (Virtual)` and `Sandbox fasilitator`) and Claim the City (`Uji Meja`, `Sandbox fasilitator`, and private `Uji Lapangan`) — in all runtime profiles including `public`. Studio Playtest rooms require authentication to create, never appear in public catalog `activeRooms`, do not create payment passes or public recaps, and keep Sandbox overrides strictly scoped to Sandbox-mode playtest rooms.

Use provider variables prefixed with `KELANA_STAGING_` in staging. Staging rejects unscoped provider keys, endpoint overrides and database variables. A sandbox Midtrans key has the `SB-Mid-server-` prefix. Local and staging checkout require the existing explicit sandbox enablement. The recorded adapters and prepared/offline fallbacks retain their respective labels.

Public rejects preview flags, sandbox checkout configuration, and POI fixture mode. Legacy non-draft QA rooms, unauthenticated private Claim team requests, and the sandbox payment notification endpoint remain unavailable in public. Public Claim play requires an [approved release](../../README.md#official-edition-seeder-and-dummy-claim-cleanup). [Production Midtrans](midtrans-production.md) defaults to disabled and requires the approved merchant, channels and exact products. Live verification and activation require the approvals tracked in the production epic.

## Verification

```sh
npm run build
node --test apps/api/test/runtime-config.test.mjs
npm test --workspace @kelana-ria/api
```

The runtime matrix uses synthetic credentials, disposable SQLite files and a loopback HTTP connection with the expected reverse-proxy metadata. It exercises invalid configuration, role isolation across restart, Secure cookies, direct route denial and redacted health without calling a live provider. Factory CI covers the remaining workspace and browser regressions.
