# Hide & Seek gameplay storyboard

The approved storyboard follows one hiding turn in a two-player Jakarta Selatan Starter round. It starts at the [Lobby handoff](https://github.com/alvintriseptia/kelana-ria/issues/435), follows a Radar exchange from both roles, and ends at the handoff to the next turn.

Download the [self-contained storyboard](hide-and-seek-gameplay-storyboard.html) and open it in a browser. Start at **Mulai & sembunyi** or use the storyboard navigation to jump to a specific part. Sample controls step between snapshots. Locations, clock readings, card draws, participants, and finding codes are simulated.

| Review area | Visual reference |
| --- | --- |
| Shared release time, private lock, and public waiting view | [Roles and head start](previews/roles-and-head-start.webp) |
| Radar preview, hider response, and the confirmed deduction | [Radar exchange](previews/radar-exchange.webp) |
| Private reward, in-person finding code, and confirmed result | [Reward and finding](previews/reward-and-finding.webp) |
| Location, stale preview, and code recovery | [Recovery](previews/recovery.webp) |

![Hider and seeker screens with the same countdown and a private hider lock](previews/roles-and-head-start.webp)

## Design decisions

- **Role and release.** Start with the role in the game header. The hider gets the next lock action, while the seeker keeps access to the public map and sees the scheduled release. A lock confirmation remains private.
- **Radar.** A dashed preview represents the requested radius. A confirmed answer uses a solid outline, readable excluded shading, and a history entry. The seeker returns to the search. The hider's incoming question, response status, and reward have their own place and deadline.
- **Finding and regrouping.** The hider shows the private code when found in person. A confirmed code or timeout records what happened and where to regroup. The next role starts from verified room state.

## Sources and validation

- [PRD and acceptance scenarios](../../Exploration_Game_MVP_PRD.md), [Starter pack](../../../apps/api/packs/official/official-jakarta-compact-seek.pack.json), and [GeoSnapshot](../../../apps/api/packs/official/official-jakarta-compact-seek.geo.json).
- The storyboard embeds the existing Kelana Ria [question art](../../../apps/web/src/assets/seek-questions.webp), [reward art](../../../apps/web/src/assets/seek-rewards.webp), game tokens, and Barlow Condensed with its [SIL Open Font License](assets/barlow-condensed-OFL.txt). The map uses the [repository’s map fixture](../../../apps/web/qa/fixtures/map/jakarta-osm.geojson) and © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright).
- Browser replay verifies the simulated navigation, text and layout. Server authorization, real GPS, timers, field use, and assistive-technology behavior require app validation.
