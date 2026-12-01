# Iteration 10 mobile browser review

2 December 2026. Local, standalone HTML from `dda18a6`. Playwright 1.65.1, Chromium 159.0.8154.6, touch emulation, no live requests or device sensors. The only subsequent HTML edit updates D14 approval copy.

| CSS viewport | Observed page width at entry | Kartu dock button | Completed interactions |
|---|---:|---:|---|
| 320 × 640 | 320 | 76 × 44 | Ten-team path below, normal motion |
| 390 × 844 | 390 | 99 × 44 | Same path, normal motion |
| 430 × 932 | 430 | 113 × 44 | Same path, reduced motion |

To reproduce, open the local HTML, choose ten teams, open Kartu, inspect the first card, return and open Skor. All ten standings rows rendered. Return to Peta, start the practice mission and submit 123456. The confirmed practice result appeared. In the lobby, select ABU. Six members and their roles appeared. Choose “Map load fails”, start the preview, retry the failure and wait for the gameplay handoff. In results, select ten teams, shared lead and the last journey. The journey heading changed to PUTIH with rank 10.

Additional checks at 320 × 640 exercised all five team-count choices on Skor, Enter to inspect and return (focus restored to the first card), a rejected code with retry guidance, and both editions with each of the three result treatments. Win, non-winning and shared-result headings differed. [320 px shared-result capture](results-320.png) · [390 px shared-result capture](results-390.png).

## Findings for implementation

- No horizontal document overflow at entry in these viewports. Inventory grid descendants showed no measured horizontal text overflow with the supplied fixture.
- The gallery section navigation links measured 34 px high, below the 44 px player target. The synthetic map dock reached 44 px. Keep gallery navigation styling out of the player component.
- At 320 px the shared-result hero fits, but its small uppercase summary labels need a larger functional type treatment and outdoor contrast review. The first fold shows only part of the summary. Preserve independent vertical access to standings and journeys.
- Gallery team names are short and its statistics are simulated. Stress long names, missing/empty records and real projected fields in the Lab. Do not port the sample point totals.
- Unverified on hardware: outdoor legibility, physical vibration/audio, virtual keyboard, safe-area insets, installed PWA, low-power rendering and screen-reader experience. This run cannot establish production privacy, server readiness, map persistence or owner acceptance of production components.
