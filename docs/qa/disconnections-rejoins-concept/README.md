# Disconnections & Rejoins storyboard

The approved recovery design keeps players on the task they were doing and checks whether their last action counted before offering a retry. Claim the City restores team authority and queue state. Hide & Seek restores the current turn and the player's authorized view.

Download the [standalone storyboard](disconnections-rejoins-storyboard.html) and open it in a browser. Start at **Koneksi terputus**, choose **Coba sambungkan**, then select one of the outcomes below **Memeriksa kiriman terakhir**. The other sections show Arena and Lobby re-entry, Claim presence verification, and Hide & Seek turn recovery. Links move between simulated snapshots.

| Review area | Preview |
| --- | --- |
| Last known timer, reconciliation, and accepted action | [Connection and receipt](previews/connection-and-receipt.webp) |
| Resume from Arena, uncertain Lobby start, or finished match | [Arena, Lobby, and results](previews/arena-lobby-and-results.webp) |
| Claim queue position, fresh location check, and expired grace | [Claim queue recovery](previews/claim-queue-recovery.webp) |
| Pending Radar, live card offer, and seeker result view | [Hide & Seek turn recovery](previews/seek-turn-recovery.webp) |

![Three Claim the City screens show connection lost, checking the last submission, and confirmed ownership](previews/connection-and-receipt.webp)

## Design decisions

- **Match context.** Keep the map and the current answer visible when already loaded. Mark the offline timer as the last value received. If only map tiles fail, use the landmark list with the match still connected.
- **Action receipt.** Open retries only when the room confirms that the previous action did not count and remains eligible. Preserve confirmed effects and avoid replaying their motion. Report an expired action or changed phase at the point where the player resumes.
- **Room recovery.** Validate access before loading live details. Handle a failed load or sign-in, keep the Lobi visible after an uncertain Start, restore the current seat and role, and open the confirmed result when play has ended.
- **Game-specific recovery.** Claim uses the original presence grace and current captain. Seek uses the active turn, action deadline, and private role projection. Restore an existing card choice or its confirmed outcome.

## Sources and verification

- [Product PRD](../../Exploration_Game_MVP_PRD.md), [Claim rulebook](../../foundation/02-claim-the-city-rulebook.md), and [in-game UX](../../foundation/08-in-game-community-ux.md).
- The storyboard embeds the approved edition art, card art, tokens, maps, and Barlow Condensed with its [SIL Open Font License](assets/barlow-condensed-OFL.txt). Maps credit OpenStreetMap contributors. Players, clocks, and room data are simulated.
- Standalone browser review covered keyboard navigation, tap targets, text contrast, branch links, and layout at 320, 390, 736, and 1010 CSS pixels. Live reconnects, GPS permission and grace behavior, seat restoration, action idempotency, and assistive technology need app validation.
