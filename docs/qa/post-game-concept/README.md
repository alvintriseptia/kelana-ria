# Post Game storyboard

The approved design shows the confirmed result, the reason it was decided, and the next action for Claim the City and Hide & Seek. It follows the game designs in [#437](https://github.com/alvintriseptia/kelana-ria/issues/437) and [#441](https://github.com/alvintriseptia/kelana-ria/issues/441).

Download the [self-contained storyboard](post-game-storyboard.html) and open it in a browser. Start with **Hasil**, then use the storyboard navigation for **Riwayat**, **Hasil lain**, **Main lagi**, and **Bagikan**. Actions link between simulated snapshots.

| Review area | Preview |
| --- | --- |
| Confirmed outcomes, deciding scores, and standings | [Final results](previews/final-results.webp) |
| Claim timeline and authorized Hide & Seek turn detail | [Match history](previews/match-history.webp) |
| Shared winners, adjusted-time tiebreak, and an incomplete match | [Alternate results](previews/alternate-results.webp) |
| Private preview, public result, and existing replay paths | [Sharing and replay](previews/sharing-and-replay.webp) |

![Claim the City and Hide & Seek final results with their deciding scores](previews/final-results.webp)

## Design decisions

- **Outcome first.** Put the winner and deciding rule together. Rediscover Blok M uses owned landmarks and discoveries. Jakarta Edition uses ownership points. Hide & Seek shows the components of the adjusted hiding time and preserves a clear reason for other terminal states.
- **History by permission.** Keep the detailed team and player records available within the authorized view. A confirmed Claim photo event stays in the history after the photo becomes unavailable. An eligible shared recap exposes the sanitized preview with aliases after explicit publication.
- **Leave or replay.** Keep an eligible replay on the existing room-creation path. A blocked or failed replay leaves the previous result available.

## Sources and evidence

- [Claim rules](../../foundation/02-claim-the-city-rulebook.md), [Claim in-game UX](../../foundation/08-in-game-community-ux.md), [Jakarta Edition](../../foundation/09-jakarta-edition.md), and [Hide & Seek PRD](../../Exploration_Game_MVP_PRD.md).
- The storyboard depicts the [current Seek engine](../../../apps/api/src/seek-engine/seek-engine.ts) using raw hiding time to break an adjusted-time tie. The PRD tie wording remains an open alignment item for the delivery issue.
- The storyboard embeds the approved edition covers and Barlow Condensed with its [SIL Open Font License](assets/barlow-condensed-OFL.txt). All names, amounts, match events, evidence states, and sharing outcomes are simulated. Browser replay checks the design. Live permissions, scoring receipts, media expiry, sharing, and assistive technology require app validation.
