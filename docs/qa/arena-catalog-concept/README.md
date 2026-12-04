# Arena Catalog and Edition Detail

This handoff covers the Arena Catalog, the community edition browser, and the shared player Edition Detail with its optional practice guide. The storyboards use sample community listings and simulated exercises. Live room and purchase actions are represented as design states.

## Storyboards

- [Arena Catalog and community editions](catalog-community.html) shows entry, the bounded results list, selection, mobile preview, access actions, and recovery states.
- [Edition Detail and tutorial](edition-tutorial.html) shows the shared entry for Hide & Seek and Claim the City, with version-specific practice, recovery, and return paths.

Open the HTML files in a browser with the `assets` folder alongside them. The links inside each storyboard jump between the illustrated states. Artwork and type load locally.

![Community edition browser with the selected edition beside the paginated list](previews/community-browser.webp)

![Claim the City Edition Detail with the same room action and optional guide as Hide and Seek](previews/claim-edition-detail.webp)

## Player journey

1. Choose a game mode in Arena. The official list follows the published catalog. Arena shows a short community preview with **Jelajahi edisi komunitas**.
2. Browse community editions with the selected mode carried over. Search by edition name, area, or creator. Filter by mode and area, and page through a bounded result set. The two-column desktop view updates the selected cover and action alongside the list. A compact preview covers the list on mobile.
3. Open **Detail edisi** for rules or take the edition’s available play or purchase action. Returning restores the query, filters, page, selected edition, scroll position, and focus when the original row is still available.
4. Both game modes use the same player-facing Edition Detail. Free editions show **Buat ruang gratis** as the primary action. Owned and paid editions use their existing access actions. **Coba Panduan** opens optional practice under **Cara bermain**. Closing or finishing practice returns the player to the same edition.
5. Practice uses the selected edition version. For Hide & Seek, the seeker previews and sends a clue, the hider chooses and submits a reply, then the search area updates. Card practice follows the edition’s draw and keep rules. For Claim the City, practice shows simulated arrival, a sample challenge, and the ownership outcome for the selected edition. Rediscover Blok M can show temporary protection. Jakarta Edition teaches permanent first claim.

## Artwork and type

| File | Use |
| --- | --- |
| [Jakarta Selatan Starter](assets/jakarta-selatan-starter.webp) and [Detail crop](assets/jakarta-selatan-starter-detail.webp) | Official cover and wide crop for Edition Detail |
| [Jakarta Transit Hunt (Wide)](assets/jakarta-transit-hunt-wide.webp) | Official cover |
| [Rediscover Blok M](assets/rediscover-blok-m.webp) | Official cover |
| [Jakarta Edition](assets/jakarta-edition.webp) | Official cover |
| [Jejak Pasar Lama](assets/example-jejak-pasar-lama.webp), [Gang Cikini](assets/example-gang-cikini.webp), and [Cari di Kota Tua](assets/example-cari-di-kota-tua.webp) | Illustrative community covers for the design fixture |
| [Barlow Condensed ExtraBold Italic](assets/barlow-condensed-800-italic.woff2) | Display type. [SIL Open Font License](assets/barlow-condensed-OFL.txt). |

The cover artwork comes from the approved Kelana Ria artwork studies in the design conversation. UI labels remain live text on solid surfaces. The community names, prices, and result counts are examples.

## Review and implementation references

Use the [existing practice content](../../../apps/web/src/edition-practice.tsx), [edition-based card resolver](../../../apps/web/src/edition-practice-deck.ts), [Claim rulebook](../../foundation/02-claim-the-city-rulebook.md), and [Jakarta Edition supplement](../../foundation/09-jakarta-edition.md) for rules and terminology. The design preview does not establish publication, entitlement, or field approval. Creator Studio, private tabletop, Lobby, gameplay, and post-game flows are outside this handoff.
