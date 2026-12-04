# Claim the City contested-landmark storyboard

The approved design follows a team from protected-landmark success through the decision to wait, the persistent queue, and the final claim or exit. It uses Taman Literasi in Rediscover Blok M and continues the player design from [#437](https://github.com/alvintriseptia/kelana-ria/issues/437).

Download the [self-contained storyboard](claim-queue-storyboard.html) and open it in a browser. Choose **Keputusan**, **Menunggu**, **Hasil**, or **Pemulihan** in the storyboard navigation. Sample actions jump between scenes. Timers, teams, card draws, and outcomes are simulated.

| Review area | Visual reference |
| --- | --- |
| Protected success, queue acceptance, and confirmed transfer | [Decision to ownership](previews/decision-to-ownership.webp) |
| Waiting from Kartu and Skor, with location grace | [Queue across tabs](previews/queue-across-tabs.webp) |
| Leaving the queue and recognition of the result | [Resolution examples](previews/resolution-examples.webp) |

![Protected success, waiting on the map, and a confirmed transfer](previews/decision-to-ownership.webp)

## Player behavior

- **Decide.** Confirm the discovery immediately and show the current owner and protection separately. The captain has 30 seconds to choose. The discovery and earned reward entitlement remain when the team skips or leaves.
- **Wait.** Keep position, wait, and stay-on-site status in the shared activity strip above the tabs. Kartu retains its own offer deadline and Skor continues to reflect confirmed ownership. Shield can extend protection without reordering the queue.
- **Resolve.** Server confirmation updates the owner, pin, score, and new protection together. Location grace holds the position while verification is pending. Each terminal state explains the reason, including a timeout, departure, exit, lock, and the end of the round.

## Source material and evidence

- [Claim rules](../../foundation/02-claim-the-city-rulebook.md), [in-game UX](../../foundation/08-in-game-community-ux.md), [tactical cards](../../foundation/03-tactical-card-compendium.md), [Jakarta Edition](../../foundation/09-jakarta-edition.md), and [Claim acceptance scenarios](../../foundation/06-acceptance.md).
- The embedded map and tokens reuse the [previous Claim storyboard assets](../claim-the-city-concept/assets). Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright). The font is Barlow Condensed ExtraBold Italic with the [SIL Open Font License](assets/barlow-condensed-OFL.txt).
- The storyboard illustrates behavior with sample snapshots. Live GPS, queue settlement, room reconciliation, and assistive-technology behavior remain implementation evidence.
