# Claim the City player design handoff

This design follows the first move after Lobby, from choosing Taman Literasi in Rediscover Blok M to a confirmed claim. It also covers the Kartu and Skor tabs and shows Jakarta Edition variants.

Open the [clickable storyboard](claim-the-city-storyboard.html) in a browser with the `assets` directory alongside it. Start from **Pilih landmark**, or use **Kartu** and **Klasemen** in the storyboard menu. In the player screens, the bottom bar switches between the three tabs. Times, prompts, card draws, participants, and server outcomes are simulated.

## Screen references

| Player flow | Reference |
| --- | --- |
| Peta, landmark details, arrival | [Map and check-in](previews/peta-and-check-in.webp) |
| Challenge, teammate view, confirmation | [Challenge and result](previews/challenge-and-result.webp) |
| Empty hand, timed reward, card confirmation, replacement | [Kartu](previews/kartu.webp) |
| Initial standings, updated shared rank, Jakarta scoring | [Skor](previews/skor.webp) |
| GPS, submission, and deadline states | [Recovery](previews/recovery.webp) |

![Claim the City Kartu reward and card confirmation](previews/kartu.webp)

## Player behavior

- **Peta.** The map and list reveal the same landmark state and preview details. The captain confirms arrival to unlock the challenge. The attempt can be resumed from the compact activity strip. Results update from confirmed discovery and ownership. The Blok M sample starts temporary protection, while the Jakarta sample shows permanent first claim.
- **Kartu.** Count pending offers in the tab. Keep reward availability and time separate from the five-card hand. The captain can save, replace, decline, or activate a card after inspecting the effect and cost. Teammates have read access to their authorized view. Confirmed activation removes the card and shows the effect. Resolving one offer leaves other offers on their own timers.
- **Skor.** Highlight the player's team and show its rank in the HUD. Blok M ranks by ownership, then unique discoveries. Jakarta ranks by ownership points. Tied teams share a rank in the applicable rule set.

## Supplied assets

- [Light Blok M basemap crop](assets/blok-m-map.svg) uses the repository's Jakarta OpenStreetMap fixture and the official pack's reference locations. Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) under the Open Database License. Attribution remains visible on the map.
- The [landmark](assets/token-landmark.svg), [park](assets/token-park.svg), and [station](assets/token-station.svg) icons come from the game's map tokens. The card category symbols and names come from the existing card faces.
- [Barlow Condensed ExtraBold Italic](assets/barlow-condensed-800-italic.woff2) is supplied with its [SIL Open Font License](assets/barlow-condensed-OFL.txt).

## Product sources

- [Player Lobby design and work issue](https://github.com/alvintriseptia/kelana-ria/issues/435)
- [Foundation UX](../../foundation/08-in-game-community-ux.md), [Claim rules](../../foundation/02-claim-the-city-rulebook.md), [tactical cards](../../foundation/03-tactical-card-compendium.md), [Jakarta Edition](../../foundation/09-jakarta-edition.md), and [acceptance scenarios](../../foundation/06-acceptance.md)
- [Official Blok M pack](../../../apps/api/packs/official/rediscover-blok-m/v1/pack.json), [basemap fixture](../../../apps/web/qa/fixtures/map/jakarta-osm.geojson), and [existing card faces](../../../apps/web/src/claim/TabletopCardFace.tsx)

The storyboard demonstrates the interactions with fixtures. App integration evidence for live GPS, server reconciliation, multi-device play, and assistive technology is tracked by the issue.
