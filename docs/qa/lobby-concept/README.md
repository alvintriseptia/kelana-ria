# Player Lobby design handoff

One player-facing lobby serves Hide & Seek and Claim the City. It brings the invitation, roster, and next action together from room creation or a guest’s invite through confirmed start.

## Storyboard and previews

Open [the Lobby storyboard](lobby-storyboard.html) in a browser with its `assets` folder alongside it. The links jump between illustrated states. Names, room codes, QR destinations, and outcomes are fixtures. The QR examples point to `example.invalid`.

![Hide & Seek host and guest see the hiding order, next action, and readiness blocker](previews/hide-and-seek-host-and-guest.webp)

![Claim the City organizer sees team readiness while a guest chooses a team](previews/claim-the-city-organizer-and-guest.webp)

## Player journey

1. **Invite or join.** Keep the edition in view while creating a room. Show the code and sharing options as soon as the room is available. Guests can follow the link or enter a code. For Claim, a valid code leads to name and team selection. Surface invalid, full, closed, or expired invitations with a retry or a way to enter a different code.
2. **Hide & Seek.** Show the hiding order to everyone and let the host edit it. Each player checks in at the edition’s configured starting point and marks themselves ready. Show who still needs to act. Changes to order clear readiness. Only the host can start once the server’s player count, readiness, and check-in requirements are satisfied.
3. **Claim the City.** Show teams, counts, and readiness. Show names and captain roles within the authorized roster. Members join or move teams within existing permissions. Captains confirm team readiness once their team qualifies. The organizer manages team and captain assignments and starts when all required teams are ready. Use the edition’s start policy. The Jakarta Edition example supports dispersed departures.
4. **Start and recover.** Put the current blocker next to Start. Keep the lobby visible while Start is pending, then hand off to the game after confirmation. Retain room context during recoverable failures. Distinguish a member leaving from a host closing the room for everyone.

## Attached assets

- The [Starter cover crop](assets/jakarta-selatan-starter-lobby.webp) and [Jakarta Edition cover crop](assets/jakarta-edition-lobby.webp) reuse the approved Kelana Ria artwork.
- The [Hide & Seek](assets/example-qr-hide-and-seek.png) and [Claim the City](assets/example-qr-claim-the-city.png) invitation graphics contain sample QR codes.
- [Barlow Condensed ExtraBold Italic](assets/barlow-condensed-800-italic.woff2) is supplied with its [SIL Open Font License](assets/barlow-condensed-OFL.txt).

## Product references

- [Arena and Edition Detail handoff](https://github.com/alvintriseptia/kelana-ria/issues/431)
- [Shared code entry and invite handling](../../../apps/web/src/join-room-modal-view.tsx)
- [Hide & Seek lobby](../../../apps/web/src/seek/SeekRoomShellView.tsx) and [server readiness and start rules](../../../apps/api/src/seek-engine/seek-engine.ts)
- [Claim invite lobby](../../../apps/web/src/claim/ClaimInviteLobby.tsx) and [team admission and readiness rules](../../../apps/api/src/claim-engine/claim-invite-lobby.ts)
- [Claim lobby and readiness contract](../../foundation/08-in-game-community-ux.md) and [Jakarta Edition start rules](../../foundation/09-jakarta-edition.md)
- [Existing keyboard focus report after joining a Claim team](https://github.com/alvintriseptia/kelana-ria/issues/433)

The storyboard is a design reference. Existing game rules, authorization, live room state, and publication controls determine eligibility. Creator Studio, private tabletop, active gameplay, and match reconnect are outside this handoff.
