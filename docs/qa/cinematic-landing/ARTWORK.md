# Artwork manifest and replacement guide

The creative owner is the Kelana Ria design team. Sources below distinguish commissioned-art dependencies, generated review studies, licensed photography, and original interface graphics. The current artwork registry at `apps/web/src/urban-journey/art.ts` points to raster files in its sibling `art/` folder.

## Current homepage

| Surface | Artwork and crop |
| --- | --- |
| Monas clue | `jakarta-adventure-1774.webp` and `jakarta-adventure-980.webp` are optimized exports of the same original ImageGen illustration generated for Kelana Ria. The left sky holds the desktop text. Phones frame the friends and Monas below the text. Keep the flame visible at the question zoom level. The question and fallback observation remain live text. |
| Opening graphics | The torn edge in `paper-edge.svg`, route, pin, brush stroke, rays and control icons are original SVG artwork created for this interface. |
| City scene | `jakarta-trail.webp` and `jakarta-trail-mobile.webp` are exports of an original ImageGen panorama for this page. The scene compresses Jakarta geography. Buttons sit over Fatahillah Square, the base of Monas and the curving railway. Keep the route and buttons aligned when changing the crop. |
| Format choice | `jakarta-seek.webp` and `jakarta-claim.webp` and their `-mobile` versions are original ImageGen illustrations for these controls. Hide & Seek shows one player hiding from a friend. Claim the City shows a group studying a building. Keep faces visible in phone crops and keep the titles and selection indicators in HTML. |

## Festival Poster archive

| Slot and historical files | Provenance and use | Replacement brief |
| --- | --- | --- |
| CH01 · `festival-friends.webp`, `festival-friends-mobile.webp`, `jakarta-print.webp`, `blok-m-print.webp` | Generated screen-print illustrations for the Festival Poster Design Lab direction. | Keep both friends and the raised photo visible. Keep the heading, edition titles and interactive controls in HTML. |
| CH02 · `jakarta-diorama.webp`, `jakarta-diorama-mobile.webp` | Generated physical-maquette study. Spatial relationships are deliberately compressed. | Landscape source at least 2000 × 900. Preserve Kota Tua, Monas and the railway as three distinct silhouettes. The mobile interface crops around the middle. Check all three button anchors on each crop. The route motif connects CH01 to CH02. |
| CH03 · `monas-detail.webp` | Detail from the CH02 study. The clue is typeset separately. | Supply a 1000 × 1400 observation plate with a clearly readable gold flame in the upper quarter. Keep the identifier and clue outside the image. |
| CH04 · `transit-miniature.webp`, `landmark-miniature.webp` | Two independently cropped, alpha-masked ImageGen model studies. The transit and landmark forms are illustrative. | Supply independent transparent WebP objects from 1200 × 1200 masters, with a common oblique viewing angle and baseline. Preserve railings, branch gaps and flame edges. The table, route diagram, label and shadow are separate layers. |
| CH05 · CSS notebook and three `memory-*.webp` files | Original ruled-paper composition. Licensed photographs listed below. Captions are editorial prompts about the city. | Supply three or more individually licensed photographs, minimum 1200 × 900. Retain a useful central 3:2 crop. Reserve the paper margin for the live caption. For commissioned portraits record permissions before publication. |
| CH06 · `workshop-book.webp`, sketch leaf and seal | Generated workshop photograph combining desk, open book and a physical model in a single replaceable review plate. Original sketch leaf, model drawing, seal and toggle are independent elements. | Deliver separate desk background (1600 × 1200), open sketchbook and miniature (registered transparent overlays). Stage them at the same angle. On phones the upper half must still read at a 390 × 300 crop. The large studio title and CTA stay in HTML. |
| CH07 · `closing-merdeka.webp` | Licensed photograph by Tom Fisk. The view returns to Merdeka Square at a greater distance. | Supply 2200 × 1000 and portrait crops. Keep the horizon and sky legible behind the closing copy. Align the tone with the opening without matching it exactly. |
| Shared compass, trail, map, journal, stamp, clue and landmark objects | Original review SVG, HTML and CSS. Brand wordmark is live type. The compass mark is a candidate landing treatment. | Keep vector strokes scalable, ambient graphics hidden from assistive technology, and complete rectangular hit areas around markers. Physical cards, separate foliage, an isolated figure, and individually photographed keepsakes remain optional production slots. If supplied, use clean alpha edges, consistent shadow direction and separate responsive layers. |

## Photograph credits

Each photograph was downloaded from Pexels, resized and converted to local WebP. Permitted use includes editorial and commercial site imagery under the Pexels License. The journal includes an on-screen illustration label. The people pictured represent daily life in Jakarta. [Pexels License](https://www.pexels.com/license/)

| File | Photographer and original |
| --- | --- |
| `memory-terminal.webp` | Naufal Fawwaz Assalam photographed the crowd at Blok M terminal. [Original](https://www.pexels.com/photo/a-crowd-walking-in-a-train-station-13822254/) |
| `memory-lane.webp` | Wahyu Prabowo photographed pedestrians among Jakarta storefronts. [Original](https://www.pexels.com/photo/street-life-in-jakarta-with-local-shops-37142938/) |
| `memory-cyclists.webp` | Novantri Muhen photographed cyclists taking a break in Blok M. [Original](https://www.pexels.com/id-id/foto/pesepeda-perkotaan-di-terowongan-jalan-jakarta-di-blok-m-40593350/) |
| `closing-merdeka.webp` | Tom Fisk photographed Jakarta at sunset. [Original](https://www.pexels.com/photo/view-of-city-during-golden-hour-2450221/) |

## Delivery and review

Export WebP or AVIF variants after approving the source composition. Preserve alpha for isolated objects. Inspect the output at 320, 390, 430, 768 and 1440 CSS pixels. Check marker positions against the visible landmark, the gold flame at every crop, text over the lightest background area and map legibility when all photographs fail. Document the creator, date, permission and exact crop for each replacement.
