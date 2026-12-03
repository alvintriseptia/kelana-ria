# Design Lab map-to-reward preview

[DS02 / #386](https://github.com/alvintriseptia/kelana-ria/issues/386) · [DS03 / #387](https://github.com/alvintriseptia/kelana-ria/issues/387) · [Owner review / #388](https://github.com/alvintriseptia/kelana-ria/issues/388) · [Gameplay and Lab contract](../design-system/README.md#design-lab-and-delivery)

## Open the local Lab

From the repository root with the Node version in `.nvmrc`:

```sh
npm ci
npm exec --workspace @kelana-ria/web -- vite --host 127.0.0.1
```

Open `http://127.0.0.1:5173/design-lab/` (use Vite's reported port). The dev entry is separate from the public build and its service worker. The schematic board uses local data. Everything in the preview is synthetic, including scores, clock, answer and outcomes.

1. In **Peta**, select **Taman Literasi** on the illustrated board or in **Daftar lokasi**, then choose **Buka misi**. Try a locked landmark to see its state and eligibility.
2. Submit `TAMAN` to see pending, rejection and the cooldown guidance. Use **Ulangi simulasi**, reopen the mission and submit `LITERASI`. The discovery and confirmed acquisition are separate messages. Open **Peta** again to see the protected marker and current owned count.
3. Open **Lihat hadiah** or **Kartu**. The fixture models a seven-minute mission with three offered cards, up to two keeps, a 60-second decision and five inventory slots. Choose **Shield** and **Simpan pilihan**. Inspect Shield, select **Taman Literasi** and confirm the one-card cost. The fixture removes Shield and extends active protection by two minutes after it confirms. **Skor** shows shared rank, the discovery tiebreaker and grouped team updates.
4. Use **Contoh hadiah** for full inventory, rejection and expiry. A full hand requires selecting a card to replace. Declining or expiring an offer preserves the discovery. **Simulasikan sambung ulang** preserves an uncommitted choice and restores a committed result without replaying an effect. **Kirim ulang peristiwa** tests duplicate delivery. **Putar ulang efek** previews the decoration separately. **Tema visual** switches between Rediscover Blok M and a Kota Arunika treatment of the same schematic fixture.

The controls and fixture adapter live under [design-lab](../../apps/web/src/design-lab). Reusable view components take projections and actions under [experience](../../apps/web/src/experience). The board reuses MapHost, MapLibre and the shared player token set. The original [pavilion illustration](../../apps/web/src/assets/map-tokens/literasi-pavilion.svg) and [schematic street geometry](../../apps/web/src/design-lab/city.ts) were drawn for this Kelana Ria preview and are available for reuse in its game UI. They contain no third-party artwork, tiles or location survey. Existing MapLibre, fonts and map tokens retain their existing licenses.

## Motion and sensory cues

Card backs deal in order before the faces turn. A pointer press or keyboard focus settles the card immediately. The selected outline and exact costs remain visible with reduced motion. The shared Motion preset emphasizes cards only after they enter the committed hand. Confirmed Shield uses a brief stamp, light sweep and three geometric accents while the persistent status explains the protection change. Score notices group direct effects, team momentum and ambient city updates.

The Lab starts with sound and vibration off. The separate controls enable either channel after a player gesture. The original confirmation chime is synthesized locally as a 170 ms triangle-wave cue. The vibration cue is a single 24 ms pulse on supported devices. Current gameplay and focus remain available when either capability is absent.

## Verify the journey

```sh
npm run build
npx --no-install playwright install --no-shell chromium
npm run qa:design-lab --workspace @kelana-ria/web
npm run qa --workspace @kelana-ria/web
```

The Lab test writes full panel captures, Chromium interaction traces and a contrast report to `apps/web/qa-results/design-lab/`. The Factory workspace job runs it with the Claim browser suite and uploads these files in the mobile QA artifact. The browser exercises 320×640 and 390×844 with motion, 430×932 with reduced motion, and the centered portrait frame at 1280×900. It checks the board and fallback, long names, roster sizes 2/3/5/6/10, optional fields, independent panel scrolling, the result link while viewing Skor, 44 px controls, keyboard/focus, rejection, reconnect, offer replacement and expiry, legal Shield activation, independent sensory preferences and the unchanged map canvas/camera. Simulated insets and viewport shrink exercise the layout with a focused field. The production check inspects the manifest, service worker and built files and requests the preview paths against the production bundle.

Compared with [Iteration 10](game-experience-reference/browser-review.md), this Lab renders real MapLibre markers and the local list fallback, shows owned landmarks and shared server-shaped ranks, and keeps one board mounted through tab changes and mission recovery. It uses only the supported observation-input fixture. Compared with the [takeover checkpoint](https://github.com/alvintriseptia/kelana-ria/commit/e62e9b92eeb5441f7b830c2bef28d091e1a20530), Skor preserves position and restores focus, the confirmed discovery and ownership are independently visible, and the Lab can replay the effect separately from duplicate event delivery.

Physical phone safe areas, OS keyboard, screen reader and outdoor/low-power rendering remain unverified. This evidence uses synthetic data and browser emulation. Owner visual acceptance and live adapter integration follow the [DS04 gate](https://github.com/alvintriseptia/kelana-ria/issues/388).

## Team roster and preparation

Use **Pratinjau lobi tim** to inspect team tiles, member roles and the current player. Vary the team count and names, then change **Cakupan daftar tim** to see selection recover and the empty state. The fixture exposes roster inspection only.

Select **Kesiapan sesi** and open **Pratinjau persiapan**. **Sudah siap** goes directly to the board. In the slow scenario, **Lewati animasi** settles the composition while the board is still pending. In the failure scenario, **Coba lagi** retries the board while keeping the session ready. **Papan siap dalam simulasi** supplies the readiness signal. **Simulasikan koneksi ruang** exercises recovery without replay or a clock change.

The browser suite captures the roster, preparation and retry states at the same three phone sizes. This uses a fixture signal and simulated reconnect. Physical-device evidence and owner acceptance remain under [#388](https://github.com/alvintriseptia/kelana-ria/issues/388).

## Final standings and journeys

Choose **Keadaan hasil**, then **Pratinjau hasil akhir**. Confirmed fixtures show a win, shared win, or respectful completion from the declared result. **Data HUD** can omit numerical fields. Standings keep their projected ranking order and tie positions. The finish accent leaves all information available and can be skipped.

Under **Perjalanan tim**, switch between available teams. **Cakupan riwayat** supplies the authorized fixture scope, including a team with no records and an unavailable history. Journey rows represent only recorded discoveries and ownership actions. They expose no route, location fix, or evidence file. **Simulasikan sambung ulang hasil** keeps the selected journey and settles the accent. In **Gagal**, **Coba lagi** restores pending and **Konfirmasi hasil simulasi** supplies the result.

The three phone profiles capture confirmed, pending recovery and selectable journey states. This uses synthetic result and history projections. Physical-device checks and owner acceptance remain under [#388](https://github.com/alvintriseptia/kelana-ria/issues/388).
