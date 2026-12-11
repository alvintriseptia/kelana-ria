# Kelana Ria landing review

The homepage at `/` is a short introduction for first-time players. The first screen offers a Monas clue, direct access to the catalog, and an entry for players with a room code.

## Review walk

1. Select **Buka petunjuk**. Try **Bunga** or **Bintang**, read the hint, then choose **Lidah api**. Read the answer, replay the clue, or choose **Pilih edisi**. The [Monas explanation](https://enjoy.jakarta.go.id/article/monumen-nasional-monas) is sourced from Jakarta Tourism. Try the same steps with images blocked and after going offline.
2. Scroll to **Kota yang sama. Petualangan baru.** The route draws as the illustrated city comes into view. Try Kota Tua, Monas, and Jalur transit with touch and keyboard. In reduced motion the route is fully visible.
3. Compare Hide & Seek and Claim the City. Follow a published edition into Arena, or open the full catalog. Rediscover Blok M displays its field-verification status while it is unavailable.
4. Use **Punya kode?** to join a room. Return with an active room to check **Lanjutkan sesi**. Open the menu or footer to check account, Studio, history, about, the configured demo video, and installation when the device offers it.

## Design and behavior

| Surface | Decision |
| --- | --- |
| Opening | **Mulai main** leads to the catalog. **Buka petunjuk** and the **Coba petunjuk** navigation link open the same question in place. The scene zooms in on Monas, instantly when reduced motion is enabled. **Tutup petunjuk** returns to the opening. See the [visual guide](DESIGN.md) and [shared vocabulary](../../../CONTEXT.md). |
| City scene | The illustrated skyline sits on warm paper above a forest green caption. A single GSAP ScrollTrigger timeline draws the route. Landmarks have stable labels and independent selection. The route appears when motion is reduced or the GSAP chunk fails to load. |
| Editions | Hide & Seek is selected initially. Links use the catalog's pack IDs and versions. The selector retains its catalog destination during loading, empty and failed responses. |
| Route and motion | `#pembuka`, `#misi`, `#dunia`, `#jalur`, and `#studio` target visible content. Legacy `#jurnal` and `#cakrawala` open the city and editions respectively. The city timeline loads on viewport approach, respects live motion settings, and reverts on unmount. The catalog and shell precache exclude the landing assets and GSAP. |

The earlier Festival Poster screenshots and licensing record remain available as [historical evidence](evidence/README.md). See the [artwork manifest](ARTWORK.md) for source and crop notes.

## Verification

Use the Node version in `.nvmrc`.

```sh
npm run build
npm run qa:landing --workspace @kelana-ria/web
npm run qa --workspace @kelana-ria/web
node apps/web/qa/cinematic-profile.mjs
python3 -m unittest discover -s factory -v
```

The browser checks support `CHROMIUM_PATH`. The landing suite and profile write viewport screenshots, a city scroll trace, journey results, and cold-load metrics under `apps/web/qa-results/cinematic-landing/`. Browser runs are synthetic. First-time-player comprehension, device behavior in the field, and actual trial conversion need participant evidence.

### Cold phone comparison

Three runs per build at 390 × 844 with Chromium 159, the same throttled profile, and the service worker disabled.

| Homepage | Median LCP | Median CLS | Initial JavaScript transfer |
| --- | ---: | ---: | ---: |
| Before redesign | 2.108 s | 0.00011 | 115,776 B |
| Monas clue | 2.184 s | 0.00065 | 106,568 B |

The GSAP bundle loaded when the city scene entered the viewport. The 390 × 844 cold start completed before that point.
