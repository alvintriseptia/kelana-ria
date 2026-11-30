# Kelana Ria gameplay concept

A clickable practice board for the active Claim the City and Hide & Seek screens. It uses the fictional Kota Arunika edition, the game’s palette, DM Sans, Barlow Condensed, and the existing question and reward illustrations. All geography, events, and timing are simulated in the page.

The Claim screens record prototype gameplay. Use the [Foundation rulebook](../../foundation/02-claim-the-city-rulebook.md) for future Claim rules and the [transition inventory](../claim-foundation-transition.md) for regression coverage.

## Open the prototype

From the repository root, install the workspace with the Node version in `.nvmrc` and serve the repository on localhost.

```sh
npm ci
python3 -m http.server 8080 --bind 127.0.0.1
```

- [Claim the City practice board](http://127.0.0.1:8080/docs/qa/gameplay-concept/)
- [Hide & Seek practice board, Pencari](http://127.0.0.1:8080/docs/qa/gameplay-concept/?mode=seek)
- [Hide & Seek practice board, Penyembunyi with a pending question](http://127.0.0.1:8080/docs/qa/gameplay-concept/?mode=seek&role=hider)

Use **Tantangan** to check in and answer, **Kartu** to keep a reward and choose its target, and **Skor** to see the confirmed zone totals. For Hide & Seek, send a Radar question, choose **Lihat sebagai Penyembunyi** in the More menu, answer and keep a card, then switch back to see the confirmed deduction. **Menu lainnya** also offers rejection, reconnection, map failure and reward-expiry simulations. **Escape** folds the current sheet or closes the More menu. The **Kurangi gerak** switch and the system preference both disable decorative motion.

## Visual references

- [Claim boards, challenge and reward at 390 × 844](evidence/claim-comparison.webp)
- [Seek Radar preview, private answer and reward at 390 × 844](evidence/seek-comparison.webp)
- [Pending, retry, reconnect, list fallback, confirmed deduction and expiry at 390 × 844](evidence/recovery.webp)
- [Compact screens and reduced motion at 320 × 640](evidence/compact.webp)
- [Player MapLibre basemap and token comparisons](map-evidence.md) with Jakarta Claim and Bandung Seek fixtures.

The comparison frames pair the current Jakarta QA sessions at commit `dff31ef` with equivalent steps in the synthetic practice edition. The map stays visible behind focused controls in both modes. The concept moves the objective and progress into a fixed band, keeps the action and its context together, uses a single primary button, and distinguishes board states with shapes and words. The Claim card offer shows a separate selection and confirmation. In Seek, dashed Radar is a draft, a muted circle waits for an answer, and hatching marks a confirmed exclusion. The private answer, code, and reward stay with Penyembunyi. [Motion contract](../../../.agents/skills/mobile-pwa/game-ui.md#active-gameplay-concept)

## Reproduce the visual checks

```sh
npm run build
npx --no-install playwright install --with-deps --no-shell chromium
node docs/qa/gameplay-concept/check.mjs http://127.0.0.1:8080
npm run qa:rulebook-claim --workspace @kelana-ria/web
npm run qa:rulebook-seek --workspace @kelana-ria/web
npm run qa --workspace @kelana-ria/web
python3 -m unittest discover -s factory -v
```

The concept test writes screenshots to `apps/web/qa-results/gameplay-concept/`. It exercises keyboard and tap, 44 px hit targets, text contrast, safe areas with simulated 44/34 px insets, preserved board DOM, role privacy, reduced motion and recovery. The baseline Seek frames come from `qa:rulebook-seek`. The baseline Claim frames were captured from the same catalog and solo QA flow as `qa:rulebook-claim`, at landmark selection, after check-in, and when the reward opened, at 390 × 844 with animation disabled. The concept uses a static SVG illustration and browser-local state, so the production MapLibre and gameplay behavior are verified through the existing app suites.

## Active player layouts for #223

The Claim and Seek player routes use a shared header, objective band, framed MapLibre stage, and action dock. Claim keeps the active edition and current objective progress in the band. Seek keeps the role and phase in the header and updates the objective for head start, active search, or an incoming question. The board takes the remaining space between the objective and the dock. Opening a sheet resizes the map while preserving its camera center, zoom, and canvas. The compact list views remain available on map failure.

Landmark details, active Claim challenges, and reward offers put the immediate task above the choice and confirmation. Reward count, selected state, and deadline use the server’s offer. The existing card-deal animation still originates from the tab. The selected card remains marked when motion is disabled. The local action spark acknowledges an enabled press, and confirmed changes still use the existing event FX. Reveal, keep, targeting, and play retain the authorized card data and controls.

### Phone comparisons

- [Claim board, check-in, rewards, and score](evidence/live-claim-board.webp)
- [Seek role, answer, card reward, and confirmed deduction](evidence/live-seek-board.webp)
- [Reduced motion at 320 × 640](evidence/live-compact-board.webp)

The live frames use seeded Compact Claim and Seek rooms against in-memory API state. The map stage uses the offline-vector view with validated game geography. The concept frames use the fictional Kota Arunika board as documented above. Actual game results retain their Indonesian language, real edition names, server-derived timers, and actual card set.

### Browser comparison

`node apps/web/qa/player-board-layout.mjs` exercises both active games with a fresh software-rendered Chromium context for every run. It submits a solo Claim challenge and keeps its reward, or answers a Seek Radar question and keeps a hider reward. Each run measures frame gaps through the interaction, transferred JavaScript, JS heap during play, and a garbage-collected heap estimate after leaving the route. To test a built baseline with the same harness, set `PLAYER_BOARD_DIST` to its static directory. The screenshots include the normal 390 × 844 route and a separate reduced-motion 320 × 640 run. The results report local mobile emulation with no network or CPU throttling. Live device behavior and graphics-process memory are outside these samples.

The 390 × 844 rows show medians of three samples. The 320 × 640 rows use one reduced-motion sample. The first run at each width also takes screenshots. Estimated missed frames use a nominal 60 Hz interval and observed animation-frame gaps. The local static server transfers uncompressed JavaScript. Heap includes JavaScript runtime allocations and excludes graphics memory.

| Route and viewport | JS bytes before → after | Median gap ms | p95 gap ms | Sample FPS | Estimated missed frames | JS heap in play MiB | After exit MiB |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Claim 390 × 844 | 2,008,027 → 2,009,808 | 16.7 → 16.7 | 83.4 → 66.7 | 35.1 → 42.0 | 73 → 42 | 15.3 → 13.0 | 1.9 → 2.1 |
| Claim 320 × 640 | 2,008,027 → 2,009,808 | 16.7 → 16.7 | 33.3 → 16.8 | 53.2 → 58.3 | 10 → 2 | 14.2 → 11.6 | 1.8 → 1.7 |
| Seek 390 × 844 | 2,012,949 → 2,014,866 | 16.7 → 16.7 | 50.0 → 33.3 | 47.5 → 51.0 | 38 → 27 | 14.2 → 12.5 | 1.8 → 1.9 |
| Seek 320 × 640 | 2,012,949 → 2,014,866 | 16.7 → 16.7 | 33.3 → 16.8 | 53.4 → 57.4 | 23 → 9 | 13.2 → 12.6 | 1.9 → 1.8 |

The motion-enabled Claim sample that captured screenshots had a p95 gap of 100 ms after the change and 83.4 ms before it. The medians across three runs were 66.7 ms and 83.4 ms. The measurements include browser work during real app requests and screenshots.
