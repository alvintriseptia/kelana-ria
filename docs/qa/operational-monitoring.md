# Operational monitoring and capacity rehearsal

## Connect the probes

Use `/api/health` for HTTPS reachability and expected runtime, map and provider modes. A 200 confirms the application answers the probe. Check the catalog and an authorized test room for readiness. The container health check remains a liveness check. [Release package and smoke procedure](deployment-package.md)

For aggregate operational data, set a generated 32-byte base64url bearer token in the private secret store as `KELANA_OPS_METRICS_TOKEN`. Use `KELANA_STAGING_OPS_METRICS_TOKEN` in staging. Scrape `GET /api/ops/metrics` through the configured HTTPS proxy at 30-second intervals with `Authorization: Bearer …`. Keep the header in the scraper secret configuration and out of URLs, command history, proxy logs, and artifacts. Restrict access at the deployment boundary where supported. Blank configuration disables both the endpoint and its counters. Disabled and unauthorized requests return a 404. Metric responses use `no-store`.

| Group | Contents and interpretation |
| --- | --- |
| Process and HTTP | Uptime and memory in bytes. Fixed totals for completed responses, client and server errors, and incomplete HTTP requests. SSE and the metrics endpoint have separate accounting. |
| Storage | SQLite file and WAL bytes, available bytes to the process, and total bytes on the volume. Values refresh at most every 10 seconds. `memory` and `unavailable` have null size fields. SQLite busy, full and other failure counters capture observed errors. |
| Game rooms | Current authorized SSE streams and accepted opens by format. `withLastEventId` counts numeric resume headers and does not identify duplicate or re-created browser sessions. `claimRoomsRecovered` counts committed active-room reconciliations after opening stored state. `claimTickFailures` counts attempts the background scheduler will retry. |
| Providers | Counts for map request failures and quota, plus SQLite-backed UTC map usage. Studio separates provider failure, global/account attempt quota, concurrency, budget errors and request throttling. Email tracks delivery failures and OTP throttle responses. Payment reconciliation counts provider outage and amount/currency disagreements that reach verification. |

Read process counters as deltas across two scrapes. Reset the baseline on restart or a decreasing counter. Keep retention and alert routing in the operator's approved monitoring system. The snapshot carries totals only. It omits account and room IDs, order IDs, request URLs, IPs, raw GPS, photo data, email, OTPs and AI prompts. Hosted API faults use a fixed structured event alongside the existing redacted provider evidence. [Provider request and credit rules](map-provider-boundary.md) · [Email delivery and domain checks](transactional-email-otp.md)

## Alert and respond

These are starting thresholds for a restricted rehearsal. Confirm them against measurements on the staging host before routing alerts. Use the designated operator and the product owner for escalation. Alert delivery needs an approved channel.

| Severity | Signal | Operator action |
| --- | --- | --- |
| Critical | Three consecutive missing or failed health probes at 30 seconds, or a SQLite full event or 5% free space or less. | Confirm the proxy and volume, pause new admissions through the supported operator procedure, and preserve the current database. Recover healthy space before resuming writes. Use the reviewed restore procedure if storage cannot be recovered. |
| Critical | Claim scheduler failures persist for one minute while sessions are active, or a test room loses its original cutoff after restart. | Stop starting rooms. Recheck game clock, state and client authorization on the recovered instance before opening access. |
| Warning | At most 15% free storage, three successive SQLite busy samples, or 5xx exceeds 2% over five minutes with at least 50 responses. Missing file-storage observations are a separate warning. | Compare disk/WAL growth and request deltas. Check lock duration and foreground request p95. Preserve sanitized counts and sample times. |
| Warning | Map reserve reaches 80% of its configured daily cap, quota denials persist, Studio budget or concurrency rejects rise, or email delivery failures repeat. | Confirm provider and deployment mode. Use the supported offline map ceiling `0` or disable hosted Studio AI with `STUDIO_AI_ENABLED=0` while investigating. Keep OTP limits in force. |
| Warning | SSE connections drop unexpectedly or the reconnect probe misses a fresh revision. | Check proxy buffering, idle timeouts and network conditions. Use an authorized test room and compare the original clock and final state after reconnect. |
| Warning | Payment reconciliation failures increase or a receipt replay changes entitlement. | Inspect recorded payment status in the authorized operator workflow. Keep settlement pending when verification is unavailable. Escalate before retries or any financial adjustment. |

For a recovery rehearsal, record the reviewed revision, runtime mode, resource limits, start and stop time, counts before and after, and the original game cutoff. Record provider modes and the failed operations only as categories. [SQLite backup and recovery](sqlite-recovery.md)

## Local capacity workload

Run on the workspace Node version after a full build. The rehearsal binds an ephemeral loopback port, uses disposable SQLite files and uses fixture-only map, Studio, email and payment responses. It waits for both the API operation and the resulting authorized SSE revision. It measures served PWA resources as HTTP transfers. Browser rendering is covered separately by the Factory mobile suites.

```sh
npm ci
npm run build
KELANA_REHEARSAL_REVISION="$(git rev-parse HEAD)" node apps/api/scripts/operational-rehearsal.mjs
node --test apps/api/test/operational-metrics.test.mjs apps/api/test/sqlite-recovery.test.mjs apps/api/test/claim-team-recovery.test.mjs
```

The stages start 4, 8 and 12 private virtual Claim matches with two teams and four distinct accounts per room. One Seek stream stays open. Each stage mixes Captain travel, member reads, observed SSE revisions, catalog visits and two settlement attempts per distinct recorded order. It disconnects between stages and sends the last observed revision when it reopens a stream. Recovery restarts the listener and stores on the same file, then tests an encrypted backup on a separate file. It advances the eight-hour game clock at 4× using a controlled clock and checks the original cutoff, the retained discovery, the required sign-in and a duplicate receipt. The packaged smoke separately exercises a process restart. The alert check uses synthetic provider outages and fixed disk values across the 15% and 5% boundaries. The SQLite full test injects that error in a disposable server.

### Measured on December 2, 2026

One Linux 6.18.64 instance on an Intel Xeon Platinum 8573C had a two-core CPU quota and 8 GiB memory limit. Node ran at 24.22.1. Values are p95 within each short, overlapping loopback burst. Seconds or minutes of sustained traffic, wide-area latency, device rendering and physical play require staging measurements.

| Active Claim rooms / teams / accounts | Claim + Seek streams | Distinct orders | Room reads | Captain travel | SSE revision | Settlement | Catalog HTML | RSS |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 4 / 8 / 16 | 16 + 1 | 4 | 123 ms | 58 ms | 58 ms | 152 ms | 56 ms | 128 MiB |
| 8 / 16 / 32 | 32 + 1 | 8 | 204 ms | 126 ms | 126 ms | 243 ms | 125 ms | 154 MiB |
| 12 / 24 / 48 | 48 + 1 | 12 | 245 ms | 179 ms | 179 ms | 304 ms | 200 ms | 196 MiB |

At the largest tier the SQLite file and WAL used 5.1 MiB. The local encrypted backup took 68 ms, listener and store restart 43 ms, and validated restore 15 ms. Readiness was unavailable during the stop and answered after restart. The eight-hour cutoff, one confirmed discovery and original paid receipt survived. Timed foreground reads, revision delivery and settlement took longer as the burst grew. SSE revision timing includes observing the acknowledged mutation's revision. The run did not isolate how much time came from HTTP scheduling, synchronous SQLite writes or game processing.

Start the restricted staging rehearsal at four concurrent virtual Claim matches and 16 Claim streams plus the separate single Seek room probe. Increase only after a soak on the review host keeps p95 room reads, mutations, SSE revisions and fixture settlements below a provisional 250 ms at that load. The figure is a planning cap for this workload. Live Seek concurrency and public admission limits require their own measurements.

### Scope and staging gate

Repeat on the reviewed staging image, target volume and HTTPS proxy. Use approved fixture credentials, private sessions, a controlled reconnect and capacity profile, and a longer soak with advancing game clocks. Track resource growth and sustained request/SSE p95 through the soak. Confirm the alert destination and an off-host encrypted restore before any production capacity decision. The local workload neither estimates live provider billing nor activates public Claim.
