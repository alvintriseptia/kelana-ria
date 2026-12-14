# Kelana Ria

Kelana Ria is a mobile-first exploration platform. [Foundation v1.1](docs/foundation/README.md) defines the product direction and Claim the City. The [PRD](docs/Exploration_Game_MVP_PRD.md) covers Hide & Seek, the shared platform and marketplace.

| Workspace | Responsibility |
| --- | --- |
| `apps/web` | The browser PWA (Vite 8 + TypeScript 7, Preact 11 + `@preact/signals` islands via `apps/web/src/ui/mount.tsx` and persistent `MapHost.tsx`, plus lazy GSAP on `/`). Keep map rendering and other browser dependencies here. |
| `apps/api` | Authoritative sessions and server integrations. Keep private state and answer keys server-side. Read provider credentials from the runtime environment. |
| `packages/contracts` | Types both apps can see. The first contract describes board, format and supported player counts. |

## Build from a fresh checkout

Use the Node 24 version in `.nvmrc` and npm 11. Run these commands from the repository root.

```sh
npm ci
npm run build
python3 -m unittest discover -s factory -v
```

The build compiles contracts before their consumers and bundles the deployable static web app in `apps/web/dist/`. For a focused build, run `npm run build --workspace @kelana-ria/web` or substitute `@kelana-ria/api`. Run `npm run clean` to clear compiler outputs.

Add dependencies to the workspace that imports them, for example with `npm install <package> --workspace @kelana-ria/web`. Commit the root lockfile with dependency changes. Both apps import public types from `@kelana-ria/contracts` using `import type`.

## Development

Run the API and `npm run dev` to open the game catalog locally. For installation and offline checks, serve the production build with `npm run preview --workspace @kelana-ria/web` on localhost or an HTTPS origin. Serve the web build at the root path. The service worker verifies the original build bytes before caching the shell.

Each edition page has a shareable address with its pack ID and version. Set `ALLOW_RULEBOOK_SANDBOX_CHECKOUT=1` on a test server to use the catalog’s test payment flow. Public sessions can launch free editions.

To enable editorial review, set `ADMIN_EMAILS` on the API server to a comma-separated list of admin email addresses, then restart the server. Sign in with an email OTP for one of those addresses and open **Peninjau** in Studio. The server promotes matching existing accounts at startup and grants the role to new accounts when they verify their email. Use HTTPS and configure email delivery on deployed servers. Reserve sandbox OTP codes for local QA.

Admins can grant or revoke the role for other registered accounts via `/api/auth/admins`. To revoke a configured admin, first remove the address from `ADMIN_EMAILS` and restart, then revoke the role from another admin account. Review decisions record the signed-in admin, action, note and timestamp.

To reproduce the mobile checks after building:

```sh
npx --no-install playwright install chromium
npm run qa --workspace @kelana-ria/web
```

The checks exercise the chooser, keyboard flow, Chromium installability and offline launch. They also measure three cold loads at 390 × 844 with a 4× CPU slowdown and throttled mobile network. Screenshots, traces and the run report are written to `apps/web/qa-results/` and uploaded with PR checks. Use the [agent guide](AGENTS.md) to claim the next issue.

## Play the Blok M demo

Open `/demo` or `/demo#tour` for **Sore di Blok M**. Two players share a screen through Melawai, Blok M Square and Bulungan. The map is schematic. Each successful stop earns one demo stamp regardless of difficulty. Failed stops still unlock the next location. Completed stops survive a visit to **Menu demo** until reload or a new trip. Leaving a stop before the result restarts that stop. The final recap exports a 1080 × 1620 PNG with the sketch, shop, album choice, portions and earned stamps. Story times are fictional. Save before restarting or refreshing. The preview and download are generated on-device.

The first-meeting demo closes with a discussion question. For follow-up sessions, open `/demo#mitra` directly. The workshop is unlisted but accessible to anyone with the URL. Create an observation task from a sample or a custom stop, test it with a partner, then reorder stops and download the private guide draft. The text file includes answer keys. The workshop keeps changes in memory only and does not publish or sync to Creator Studio.

Open `/demo#gultik` for **Seporsi menurut siapa?** Both players memorize the same fictional reference. Each starts and stops the pour once. B sees only whether A poured too little, too much or the exact reference. The team must be within 10% of the combined target and each serving within 25% of the reference. No vendor data or partnership is implied.

Open `/demo#soundtrack` or choose **Buku ini punya soundtrack?** Two players pick different books, preview masked album titles for 15 seconds, then keep one book. Open up to two of three crates and lock a matching album within 45 seconds. The untimed option removes both timers. Books, albums and crate contents are fictional. Every book has exactly one match.

Open `/demo#melawai` for **Lost in Little Tokyo**, or choose it from the demo menu. Two people share one device. Explore six fictional storefronts, choose a practice tier, then hide the screen from the guesser. Sketch the secret shop from memory and pass the device to lock one guess. The comparison card downloads as a PNG. Practice rewards have no match value. An untimed option is available.

Open `/demo` on the dev server, Vite preview or the single-origin server with `SERVE_WEB=1`. From **Menu demo**, choose Taman Literasi or M Bloc Space, then tap a marker or press a letter and submit. After the round, select **Tantang teman** to write a clue and pass the same device to a friend. The 60-second timer is optional.

This is an illustrated, single-device simulation. It uses no room, login, location, payments or live scoring. Reloading clears the round and any custom clue. The demo is separate from the installed catalog's offline cache. The route is accessible to anyone with the URL once deployed.

Use `npm run build` to generate both entries, then `npm run qa:demo --workspace @kelana-ria/web` to test the built demo in Chromium. The browser checks cover keyboard and touch input, both scoring outcomes, timeout, pause and the private handoff.

## Run the current rulebook build

Hide & Seek is available to play on both Jakarta boards. Claim drafts and previews remain available while the server blocks prototype checkout and room admission. See the [transition inventory](docs/qa/claim-foundation-transition.md).
After building, start the API in one terminal and the web server in another.

```sh
npm start --workspace @kelana-ria/api
npm run dev
```

Visit `/` for the landing page or `/catalog` for the Game Catalog. Open an official **Hide & Seek** edition, choose **Main Grup**, and share the room code or QR invite with friends on separate devices. Official editions are authored as validated `RulebookPack` and `GeoSnapshot` JSON under `apps/api/packs/official/`. The local server stores packs, accounts, sessions, scores, and recaps in `apps/api/.data/kelana.sqlite` (configurable via `KELANA_DATABASE_PATH` or `SOLO_DATABASE_PATH`).

Run `npm test --workspace @kelana-ria/api` for server rules, Rulebook validators, Claim & Hide & Seek engine transitions, Auth OTP, persistence, SSE, entitlements, Midtrans webhook security, and HTTP provider adapters. Run the Playwright mobile QA suites against a production build:

- `npm run qa --workspace @kelana-ria/web`: mobile browser, cold-load budget, PWA installability, `Coba Panduan`, and landing page checks.
- `npm run qa:rulebook-claim --workspace @kelana-ria/web`: Claim checkout denial and recorded-sandbox verification that the provider is never called.
- `npm run qa:rulebook-seek --workspace @kelana-ria/web`: multiplayer Hide & Seek, clue privacy, Thermometer, photo proofs, map fallback, role swap, and lobby turn order.
- `npm run qa:rulebook-studio --workspace @kelana-ria/web`: full Studio Kreator visual lifecycle, map editor, dry-run simulator, draft deletion, private draft playtest rooms, editorial review, publish, and Midtrans settlement.
- `npm run qa:player-errors --workspace @kelana-ria/web`: actionable inline errors, toasts, offline replay dedup, and reconnect recovery.

Set `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN` (optional `CLOUDFLARE_AI_MODEL`, defaulting to `@cf/zai-org/glm-4.7-flash`) plus `GEOAPIFY_API_KEY` in the API runtime environment to enable live edition generation and Geoapify walking-route refreshes. When those variables are unset, the API serves validated official Rulebook packs and deterministic route snapshots. Run `npm run capture:integration --workspace @kelana-ria/api` to write a redacted evidence bundle to `apps/api/.data/integration-evidence.json` (labeled `live` when credentials are configured, or `recorded-rehearsal` with a local HTTP stub otherwise; pass `-- --require-live` to enforce live credentials). See [live integration evidence](docs/qa/live-integration-evidence.md) for provider quotas, data rights, and recorded rehearsal results.

## Run an interactive Hide & Seek playtest room

```sh
npm run build
ALLOW_SANDBOX_AUTH_OTP=1 SOLO_DATABASE_PATH=:memory: npm start
```

Open **Studio Kreator** (`http://127.0.0.1:8787/?play=rulebook-studio`), sign in with Email OTP, and open **Uji Coba** on a Hide & Seek draft (or official edition as the configured official edition manager) to launch a private **Sandbox** or **Uji Meja (Virtual)** room. Open the invite in a separate browser profile for the second seat. Each player can select **Lokasi simulasi kamu** in the lobby and in the playtest panel on the game board; in **Sandbox** mode the host can also pause, advance the room clock by one minute, five minutes, or to **Akhir fase**, and grant cards. Public player rooms live under `/catalog` without QA controls.

Run the two-seat browser test with `npm run qa:seek-mode --workspace @kelana-ria/web`.

See the [runtime profiles and configuration](docs/qa/runtime-configuration.md) for staging and public startup.

## Studio Kreator & Midtrans sandbox checkout

Open **Studio Kreator** (`/?play=rulebook-studio`) and sign in with Email OTP to clone an official template, edit map points and rules, submit for editorial review, and publish to `/catalog`. Use a Hide & Seek pack to run a private live playtest (`Main Uji Coba (Draf)`) or test one-time checkout.

Set `MIDTRANS_SERVER_KEY` in the API runtime environment to enable live Midtrans Snap sandbox requests (`POST /snap/v1/transactions`, `GET /v2/{order_id}/status`, and SHA-512 verification on `POST /api/rulebooks/midtrans-notification`); optionally override `MIDTRANS_SANDBOX_SNAP_URL` and `MIDTRANS_SANDBOX_API_URL`. When `MIDTRANS_SERVER_KEY` is unset, the API runs in clearly labeled `recorded-sandbox` mode so checkout, idempotent settlement, and pack ownership entitlements can still be verified offline and in CI without committing secrets.

## Run the release regression suite

Run `npm run qa:release --workspace @kelana-ria/web` after building. The suite plays both Hide & Seek boards from `/catalog` to terminal state with reload persistence and inspiration credit (`A18`) checks. It also verifies that both prototype Claim boards reject Solo and Group starts. Results go to `apps/web/qa-results/release-report.json`. The [historical release matrix](docs/qa/release-readiness.md) records earlier prototype runs.

## Run a single-origin production server (phone & field testing)

After running `npm run build`, serve both the built PWA (`apps/web/dist/`) and `/api/*` from a single Node process (ready to sit behind HTTPS / reverse proxy for phone installability and live field checks):

```sh
npm start
```

Set `HOST=0.0.0.0`, `PORT=8787`, `SOLO_SECURE_COOKIE=1` (behind HTTPS), and optional provider keys (`CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN`, `GEOAPIFY_API_KEY`, `MIDTRANS_SERVER_KEY`). Check `GET /api/health` for active provider/map modes and `GET /api/map/usage` for server-side Geoapify tile and routing credit estimates. Ready-to-run human and field protocols live in [`docs/qa/`](docs/qa/).

Studio's POI curator uses OpenStreetMap through Overpass. Set `OVERPASS_API_URL`
to override the provider endpoint or `OSM_POI_MODE=fixture` for deterministic
local rehearsals. The signed-in curator endpoint receives a drawn polygon and
returns attributed suggestions that require field verification before submission.
The start position, existing draft points and zones are used locally. If live
curation is unavailable, the response labels its suggestions as synthetic.

Studio AI chat resolves guide place names through a bounded Overpass search.
Set `NOMINATIM_API_URL` to use a configured Nominatim instance. When place
lookup is unavailable, the API returns names for manual placement. Draft
proposals require creator selection and field review before publication.

### Official edition seeder and dummy Claim cleanup

Official Hide & Seek packs (`official-jakarta-compact-seek`, `official-jakarta-wide-seek`) load on startup through `apps/api/src/official-packs.ts` and `apps/api/src/rulebook-store.ts`. The obsolete dummy prototype Claim packs (`official-jakarta-compact-claim` and `official-jakarta-wide-claim`) have been removed from the catalog.

The local and staging runtimes make **Jakarta Edition** and **Rediscover Blok M** playable from `/catalog` on startup. Choose **Buat ruang gratis** and sign in to create either lobby. Share the invite so guests can join by name and choose a team. The Blok M bundle supports 2–6 teams of 2–4 players. These environments use bundled, field-unverified content. The public runtime uses the approved-release path below.

Versioned official Claim bundles live under `apps/api/packs/official/<edition>/v<version>/{pack.json,geo.json,manifest.json}` with a validated `claim-city-rulebook-v2` pack (`meta.isOfficial: true`), pinned `GeoSnapshot`, canonical SHA-256 `contentHash`, `provenance`, and `stage` (`synthetic-fixture`, `private-candidate`, or `approved-release`). Manage official Claim bundles and legacy cleanup explicitly via:

```sh
npm run build
npm run seed:official -- --mode <preview|release|cleanup|pause|withdraw> [options]
```

- **Database target (`--db`)**: Pass `--db <path>` or set `KELANA_DATABASE_PATH` / `RULEBOOK_DB_PATH` / `SOLO_DATABASE_PATH` (default `:memory:` only with `--dry-run`). Use a separate disposable SQLite DB for local preview/test runs; the CLI never implicitly resets a database.
- **Preview mode (`--mode preview --organizer <userId> [--edition <id>] [--version <n>] [--packs-dir <path>] [--dry-run]`)**: Opt-in local/test only; refuses `NODE_ENV=production` or `KELANA_ENV=production` and unsafe production preview/sandbox flags. Validates all selected bundles atomically before writing private `draft` records owned by the verified organizer account (`users` table). Official answer keys stay server-side (`correctChoiceId`, `acceptedAnswers`, `numericRange`, and `learningExplanation` are stripped from Studio HTTP projections). Identical repeated seeds are `noop`; changing content when a frozen Competitive Tabletop room exists fails with `frozen-room-exists` (bump the version or close the frozen room first). Preview drafts never appear in `/catalog`, templates, or checkout.
- **Release mode (`--mode release [--edition <id>] [--version <n>] [--packs-dir <path>] [--dry-run]`)** registers a free, field-verified Claim edition in the target database. Run it after the edition and deployment receive [public beta approval](https://github.com/alvintriseptia/kelana-ria/issues/375). The bundle must use the `approved-release` stage and bind `releaseApproval` to `(packId, version, contentHash, approvedAt, evidenceRef)`. Use a new version for a field-reviewed release if the target database already contains its private candidate. Once registered, the edition appears in `/catalog`. Signed-in organizers can select **Buat ruang gratis** to create independent team lobbies. Repeating the command for the same active release is a no-op.
- **Per-edition pause / withdraw (`--mode pause|withdraw --pack-id <id> --version <n> --reason <text>`)**: Independently marks one official `(packId, version)` as `paused` to remove it from public listings and block new admission without destroying active supported rooms, passes, recaps, orders, earnings, or entitlements.
- **Allowlisted dummy Claim cleanup (`--mode cleanup [--dry-run]`)**: Operates strictly on `official-jakarta-compact-claim` and `official-jakarta-wide-claim`. Reports `beforeCount`, `afterCount`, `deleted`, and `withdrawn` as JSON. Disposable dummy rows with zero references across orders, earnings, entitlements, passes, live rooms, pending orders, review audit, recaps, field tests, studio guide docs, and frozen team rooms are deleted; any dummy row with protected references is retained in `paused` (`obsolete-dummy-claim-withdrawn`) status with exact `protectedRefs` counts for owner review. Unrelated Hide & Seek editions, community content, accounts, payments, entitlements, and history are never touched.
- **Recovery**: Re-run with `--dry-run` first to inspect preflight validation errors or reference counts; failed multi-bundle seeds roll back atomically without partial writes, and repeated `cleanup` or identical `preview` seeds are idempotent.

### Play Rediscover Blok M locally (private unverified candidate)

`apps/api/packs/official/rediscover-blok-m/v1/` is a **private desk candidate** (`stage: "private-candidate"`) with 16 provisional Blok M Core landmarks, unverified desk coordinates/prompts/walking routes, and a 120-minute working duration. It is **not** field-verified (`#339`) and **not** approved for public release (`#340`, `#278`).

1. Build and start a local server using a disposable SQLite database and sandbox Email OTP:
   ```sh
   npm run build
   ALLOW_SANDBOX_AUTH_OTP=1 KELANA_DATABASE_PATH=./apps/api/.data/blok-m-preview.sqlite npm start
   ```
2. Open `http://127.0.0.1:8787/?play=rulebook-studio`, sign in with Email OTP as the organizer (and in a second browser profile/incognito window sign in as the second team captain to copy their Account ID).
3. Seed the private candidate draft for your organizer Account ID (`<ORGANIZER_USER_ID>`) in one command (safe to re-run; idempotent):
   ```sh
   npm run seed:official -- --mode preview --edition rediscover-blok-m --version 1 --organizer <ORGANIZER_USER_ID> --db ./apps/api/.data/blok-m-preview.sqlite
   ```
4. Reload Studio Kreator, select **Rediscover Blok M (Kandidat Privat)** under private official drafts — its walking routes, starting landmarks, and virtual challenge parameters load automatically with no manual JSON import. Paste the second captain's Account ID, click **Bekukan draf dan buat lobi**, have both captains click **Tim siap**, and click **Mulai pertandingan**.

### Prototype Claim zone geometry

A legacy Claim edition (`claim-city-rulebook-v1`) can carry `GeoSnapshot.claimZonePolygons` (closed coordinate rings of 3–48 corners, up to 32 non-overlapping zones covering assigned landmarks). The optional field hashes with the snapshot and remains exercised via isolated synthetic fixtures in `apps/api/test/fixtures/legacy-claim-fixture.mjs`.
