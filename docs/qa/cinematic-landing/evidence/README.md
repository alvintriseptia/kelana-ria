# Browser review evidence

Tested implementation `8f3e3913bd2a374f5950b6dccbeeb3afc47193eb` against main `ec47b64755a08d03ecbe0dc02a9a68e9adad84de`. Node 24.22.1, Linux, Chromium 156.0.8078.79. All interactions and device sizes below were exercised synthetically. Physical phones, assistive-technology users and real exploration sessions remain untested.

The opening screenshots, five-viewport journey checks and internal cold-load profile were refreshed for the Blok M transit poster on Node 24.22.3. Catalog measurements and other chapter screenshots retain the earlier baseline. The journey checks exercise train movement on scroll at 390 px and its static reduced-motion equivalent at 430 px.

## Rendered chapters

| Chapter | Desktop 1440 × 900 | Mobile 390 × 844 |
| --- | --- | --- |
| 01 · Opening | [Desktop](1440-pembuka.jpg) | [Mobile](390-pembuka.jpg) |
| 02 · City diorama | [Desktop](1440-dunia.jpg) | [Mobile](390-dunia.jpg) |
| 03 · Monas discovery | [Desktop](1440-misi.jpg) | [Mobile](390-misi.jpg) |
| 04 · Crossroads | [Desktop](1440-jalur.jpg) | [Mobile](390-jalur.jpg) |
| 05 · Adventure journal | [Desktop](1440-jurnal.jpg) | [Mobile](390-jurnal.jpg) |
| 06 · Studio Kreator | [Desktop](1440-studio.jpg) | [Mobile](390-studio.jpg) |
| 07 · City horizon | [Desktop](1440-cakrawala.jpg) | [Mobile](390-cakrawala.jpg) |

## Verification

| Check | Observed result |
| --- | --- |
| Workspace build | TypeScript and the production Vite build passed. The build emitted its existing large-chunk warning for the map renderer. |
| Public landing and catalog | Existing landing, video facade, route split, join, resume, PWA, keyboard, offline shell, installability and catalog budget checks passed. |
| Existing Design Lab | Board, roster/readiness, results, recovery, phone, contrast and production isolation checks passed. |
| Cinematic chapters | All seven chapters were reached at 320 × 640, 390 × 844, 430 × 932, 768 × 1024 and 1440 × 900. Browser assertions found zero horizontal page overflow and zero undersized visible journey controls. |
| Interaction and recovery | Verified landmark selection, correct and incorrect answers, replay, skip, format switching, journal turns, sketchbook, chapter progress, Escape and focus restoration. Verified reduced-motion state and zero remaining ScrollTriggers after unmount. |
| Product destinations | Created a real local Hide & Seek lobby from the catalog, joined from the preview as another browser guest, resumed the saved room, and dismissed the local shortcut. Verified the Studio authentication gate, account and about dialogs, history, configured video and a synthetic install prompt. |
| Failure paths | The loaded mission stayed usable offline. A missing image left its story and hotspot controls available. Reconnect and retry restored catalog editions. A disconnected browser closed the video. Cold offline entry to the internal Lab is outside the shell precache by design. |
| Isolation | Public sourcemaps, manifest and generated service worker excluded the journey modules and review artwork. |
| Runtime and repository checks | Five current API runtime-profile tests and all 67 Factory unit tests passed. |

The opening primary CTA had a computed contrast ratio of 8.12 to 1. Visual inspection covered the rendered mobile and desktop chapters. Changes during review included protecting the mission’s gold-flame crop, placing the selected miniature ahead of long mobile descriptions, tracing the final chapter at the bottom of the document, and making image-failure and motion cleanup deterministic. [Journey results](journeys.json)

## Cold-load measurements

Three fresh 390 × 844 Chromium contexts per surface, DPR 2, 4× CPU slowdown, 150 ms latency, 1.6 Mbps down and 750 kbps up. Medians follow the repository profile. The public catalog measurement includes service-worker transfers. The isolated review bundle measures initial page-script transfer with the worker disabled. The two figures describe different entry points.

| Surface | LCP | CLS | Transferred JavaScript |
| --- | ---: | ---: | ---: |
| Public catalog | 1.480 s | 0.000 | 48,196 B |
| Internal opening | 1.088 s | 0.012 | 28,582 B |

The public catalog met its existing budgets of 2.5 s LCP, 0.10 CLS and 100 KiB of JavaScript. The preview’s journal photographs, workshop and horizon stayed off the opening’s request list. The diorama and nearby landmark detail were eligible for Chromium’s native lazy loading. These runs provide a baseline for the review build. [Catalog measurements](catalog-profile.json) · [Internal opening measurements](profile.json)

## Remaining evidence

Review final place accuracy and source permissions with the art owner, including the generated monument and transit studies. The workshop currently combines its tabletop and model in one photographic plate. Test outdoor contrast, real-device motion, installed PWA lifecycle and first-time visitor comprehension before the public integration decision.
