# Game Experience Design — reference pack

**Reference only · Owner-approved direction discussed 2026-12-01 · Not a production implementation.**

This pack accompanies [DS01 #384](https://github.com/alvintriseptia/kelana-ria/issues/384), [DS02 #386](https://github.com/alvintriseptia/kelana-ria/issues/386), [DS03 #387](https://github.com/alvintriseptia/kelana-ria/issues/387) and [DS04 #388](https://github.com/alvintriseptia/kelana-ria/issues/388). Design decision IDs are local to this pack, not Foundation decision IDs.

Open [experience-reference.html](./experience-reference.html) locally in a browser (download raw file or use a checkout). It is a self-contained reconstruction of the discussion's illustrative wireframes and interaction demos, not an export of the original ChatGPT widgets, not approved production artwork, and not a replacement for the future shared-component Design Lab. No external dependencies, real GPS, server calls, or live game data. All fixtures are synthetic. A GitHub source preview does not execute HTML.

## Current review status · 2 December 2026

Use iteration 10 as the visual reference. The owner approved Nature Green (Forest `#104A40`, Lime `#D9F181`) during finalization. This supersedes the provisional D14 palette and historical pending-color notes below. Token pairings still need contrast checks in rendered components. The five-scene opening, horizontal multi-team score strip, inventory carousel and isolated finish cinematic are historical alternatives. See [reference browser evidence](browser-review.md) and [canonical specification delivery](https://github.com/alvintriseptia/kelana-ria/issues/384).

## How to use

Read the relevant rows and corresponding examples, then inspect existing production components. The reference captures intention, not pixel-perfect acceptance. Do not copy third-party game branding, illustrations, sound, or screenshots into the product. Do not hardcode illustrative teams, ranks, card effects, timings, or mechanics. The exact images returned by the original conversation's dynamic image searches are not available for export here; the reference names and original search themes below preserve their intent. No third-party images are redistributed.

## Approved direction and reference index

| ID | Approved direction | Reference / demonstration |
|---|---|---|
| D1 | PC-game feel throughout in-game, spectacle reserved for important moments | Hearthstone tactile interaction; Persona 5 expressive UI; Civilization VI world feedback; Marvel Snap game juice |
| D2 | Modern Competitive visual direction | Valorant menu, agent selection, victory graphics; not military/futuristic branding |
| D3 | Bright & Energetic default, Dark & Intense cinematics | Valorant light editorial and dark cinematic; The Finals sporty option was compared but not chosen as main atmosphere |
| D4 | Angular & Tactile with layered depth | HTML component comparison A/B/C; chosen C, sharp B selectively in cinematics |
| D5 | Bold condensed display + clean functional typography | HTML typography sample; evaluate Barlow Condensed / DM Sans existing fonts first |
| D6 | L1 100–200ms; L2 200–500ms; L3 600–1500ms; L4 2–4s, skippable | Motion lab; anticipation, impact, follow-through; envelopes provisional, never delay authoritative state |
| D7 | Graphic Impact + Cinematic Energy | Valorant / Persona 5 directional graphics; Hearthstone / League of Legends reward glow; Street Fighter 6 / Splatoon expressive option compared, not adopted wholesale |
| D8 | Adaptive Game HUD | HTML mode switching, map-first / mission / inventory / event / cinematic; preserve map and authorized actions |
| D9 | Player-centric multi-team HUD | HTML 2/3/5-team standings; own team, rank/time where applicable, contextual events, emblems; five is not a limit |
| D10 | Minimal pastel basemap + tactical game layer | HTML toggle; Mapbox-style pastel cartography and tactical strategy-map inspiration; no real-time 3D requirement |
| D11a | Composable landmark states | HTML marker gallery and claim impact; ownership color, state shape/icon, modifiers, focus, stable settlement |
| D11b | Collectible & Tactile Cards | HTML card anatomy, reveal, store, inventory; existing offer/selection/replace/decline/targeting rules are authoritative |
| D11c | Mission-driven challenge templates | HTML mission example, code/photo/choice/multi-step presentation ideas; supported types only |
| D11d | Context-aware competitive feedback | HTML ambient vs own-team momentum vs incoming effect; no interruption of input, no hidden-information leaks |
| D11e | Emotional game lifecycle | HTML lobby, opening, final stretch, finish; all teams' journeys, optional phases, confirmed results, no replay on reconnect |
| D12 | Cinematic + tactile audio, optional haptics | HTML original synthetic audio sampler; no continuous exploration BGM, independent controls, graceful unsupported fallback |
| D13 | Shared DNA, unique edition identity | HTML Blok M / Jakarta theme comparison, protected team and semantic tokens; no theme editor scope |
| D14 | Nature Green | Forest primary and Lime accent. Urban Energy remains a historical comparison. |
| D15 | Geometric Editorial + Stylized 3D | Asset reference briefs below; static 3D-style artwork, original/licensed, not a real-time 3D engine |
| D16 | Functional / Expressive / Immersive profiles | HTML three-surface comparison (Studio / catalog / gameplay) |
| D17 | Production-component Design Lab, incremental Golden Vertical Slice | HTML reference path is illustrative only. Actual DS02/DS03 use real reusable components; owner approval DS04 before significant live visual rollout. |

## External moodboard — lookup prompts, not bundled assets

| Reference | Look for | Apply to Kelana Ria | Avoid |
|---|---|---|---|
| Valorant | Agent selection UI, competitive menu, match victory, player cards, diagonal motion graphics, light cream/red editorial layouts | Condensed headline hierarchy, hard-edged asymmetric layout, directional transitions, cinematic impact | Copying logo, characters, weapon/military aesthetic, exact layouts |
| Hearthstone | Card opening, legendary reveal, card collection, playing effects | Card lift/flip, object thickness, tactile settlement, anticipation, controlled light | Fantasy ornaments, direct card art/audio copying |
| Persona 5 Royal | Dynamic menu typography, all-out attack graphics, battle results | Kinetic typography, authored compositions, graphic impact | Exact characters, red-black brand, excessive visual noise |
| Civilization VI | City territory map, world changes, wonder completion | Ownership changes that feel consequential, map-as-world feedback | Territory mechanics not present in edition |
| Marvel Snap | Card reveal, reward impact and victory screens | Layered visual feedback, tight timing, restrained shake | Superhero artwork, monetization/rarity mechanics |
| Legends of Runeterra | Card interface, board, reward animations | Tactile card art and readable state hierarchy | Fantasy IP and copied effects |
| Sea of Thieves | Adventure map, navigation menu, inventory, quest reward | Exploration cues and physical object feel | Parchment/pirate visual direction as main style |
| The Finals | Yellow/black game-show UI, victory and score graphics | Competitive energy, celebratory accents | Full sports-show palette as chosen brand |
| League of Legends | Hextech reward opening, glowing particles | Cinematic lighting and reveal choreography | Magical framing or copied sound/music |
| Street Fighter 6 / Splatoon 3 | Drive impact, ink splashes, halftone | Compared for expressive impact; use restraint | Random splashes, chaotic arcade style |
| Fortnite | Stylized 3D inventory props, compass/backpack/reward objects | Volume and material in original static game-object art | Characters, item artwork, mandatory 3D runtime |
| Jet Lag: The Game | Map graphics, team-color cues, travel competition scoreboard | Real-city competitive context and energy | Copying brand/design or treating 1v1 as universal |
| Pastel street cartography | Minimal pastel city streets, light road hierarchy, muted buildings/parks | Real basemap remains quiet and legible | Replacing accurate geography with decorative illustrations |
| Tactical strategy map | Objective markers, state overlays, team emblems | Tactical game layer above real geography | Obscuring street names, perpetual glow or map remount |
| Geometric urban editorial | Angular city skyline, travel posters, bold vector city shapes, geometric team emblems | Original edition cover, identity, mission graphic | Generic icon-only or copyrighted artwork |
| Stylized 3D objects | Compass, navigation arrow, deck, shield, card artwork with material depth | Original static artwork and optional parallax/light | New renderer solely for decoration |

## Choreography reference (semantic state is immediate)

| Interaction | Anticipation | Impact | Settlement |
|---|---|---|---|
| Primary button | Local compression | Tactile click | Release; pending separate |
| Landmark selection | Elevate | Focus ring | Stable selected state |
| Confirmed landmark claim | Lift | Ownership swap, ripple, geometric burst, score delta | Stable owner/emblem/status |
| Card reveal | Lift, short suspense | Flip, light sweep, shards | Readable card face |
| Keep reward | Confirmed kept card lifts | Flight to actual inventory | Updated slot and count |
| Mission success | Confirmed result | Kinetic title, subtle ring, cue | Objective state and available next action |
| Mission failure | Brief feedback | Restrained shake/outline | Constructive retry/recovery |
| Opponent event | None or brief entrance | Small feed | Nonblocking log |
| Own rank change | Directional cue | Animated rank/score | Actual authorized standings |
| Incoming curse | Short urgent cue | Graphic impact | Readable active effect, no input loss |
| Game start | Only when applicable | Skippable cinematic | Live game, no clock mutation |
| Game finish | Confirmed outcome | Celebration, not false victory | Factual standings and journey |

## Implementation boundaries

- Reference HTML is intentionally independent of app code. Do not paste it wholesale into production. DS02/DS03 must implement and preview the same production-ready components.
- Reuse Preact/Signals, Motion, existing game-motion helpers, GameFxOverlay, MapHost and MapLibre. GSAP remains landing-only. Rive remains deferred (#224).
- Existing server rules, timers, permissions, visibility and gamepack-defined behavior outrank all mock data. No fictional Detour behavior, rarity, fixed inventory size, automatic card grant, ranking tiebreak, or 1v1 assumptions should be inferred from samples.
- Keep mobile 390×844 and 320×640, keyboard, reduced-motion, mute, recovery, no duplicate effects or map remount, existing catalog startup budget.
- Use this index selectively, not as an obligatory full context read for unrelated tasks. Preserve source provenance. No field test or verified token savings claimed.

## Golden Vertical Slice

Explore → select landmark → mission → confirmed result → claim (when the format permits) → reward offer/reveal/select/settle (when granted) → authorized standings feedback. Synthetic five-team Blok M-inspired scenario, with 2/3/5 fixtures and other edition/theme previews. Owner evaluates actual interactive DS02/DS03 output at DS04, not this reconstructed reference pack.

## Owner review iteration 02 (pending color approval)

- Scoreboard feedback: do not append "/ YOU" to the team-name line. Use equal-width columns, consistent emblem/name/score rows and an absolutely positioned YOU badge plus outline; preserve team colors, names and semantic identity. Verify 2/3/5-team layouts at mobile widths. This addresses the reported layout defect in the reference only; actual browser verification remains pending.
- Nature Competitive is a proposed refinement of D14: retain existing product identity by using Forest Green `#104A40` and Adventure Lime `#D9F181` from [existing rulebook CSS](../../../apps/web/src/rulebook-seek-play.css), retaining Deep Navy, Warm Cream and Adventure Gold as supporting colors. Forest primary actions use light text; lime is a high-energy accent. Red team ownership and semantic danger are unaffected. HTML defaults to the proposed preview and includes a toggle to compare the original Urban Energy option. **Do not treat this as an approved D14 change or apply it to production until the owner confirms.**
- Other reported broken behavior is not yet triaged. Iterate on specific examples rather than broad rewrites. Preview is not yet browser-verified.

## Owner review iteration 03 — approved inventory direction

Owner approved grid inventory with dedicated card inspection rather than a horizontal carousel. Keep inventory calm and immediately scannable, with game-like card anatomy, capacity and empty slots where applicable. Tap a card to enter focused inspection; display actual effect, eligibility, cost, target and explicit use/confirmation according to authoritative rules. Back returns to the collection and restores focus. Keep reward acquisition separate: reveal, choose, and settle according to the edition's actual offer rules. The HTML now demonstrates a three-column, five-slot illustrative fixture and a persistent Kartu dock; exact columns, dimensions, capacity and artwork are not locked. The preview use action never consumes a card. Nature palette approval remains pending separately. No browser verification yet.

## Owner review iteration 04 — distinguish motion effect scope

The previous motion sampler reused the same slide for L1/L2 and impact for L3/L4; it did not demonstrate the approved D6 distinction. Updated examples: L1 local button compression/shadow release (~160ms); L2 spring-like contextual sheet entrance over a stationary map (~380ms); L3 confirmed claim with local ownership pop, ripple, directional banner and score delta (~900ms); L4 scene-level choreography with directional shutters, buildup, kinetic title, team reveal, climax and readable result (~2.9s, skip to settled result). Reduced motion shows equivalent final states. These are reference demonstrations, not new timing mandates, and browser validation is pending. Use semantic scope and consequence rather than duration alone to choose level. Do not delay server state or interrupt essential player controls for decoration.

## Owner review iteration 05 — persistent Skor tab and complete mission templates

Skor was incorrectly implemented as a full overlay while Kartu retained the main dock. Peta/Kartu/Skor are peer navigation destinations: Kartu and Skor now share the persistent dock shell, independent scrollable content and selected-tab indicator; Skor retains aligned team emblems, names, scores and the YOU badge. Score updates refresh relevant content without recreating the tab shell. Mission briefing is a focused task, not a fourth tab, and has an explicit return action.

Replace the earlier bare input examples with a shared mission presentation: angular illustrated hero, mission type and location, clear briefing, numbered objectives, response area, primary action, constructive recovery and confirmed practice result. The gallery now previews code observation, simulated photo evidence, multiple choice and multi-step checklist examples; the map-to-mission flow uses the same presentation with a separate synthetic landmark scenario. These are illustrative presentation variants, not approval of additional mechanics, camera requirements or actual GBK answers. Keep game state authoritative and no automatic reward assumption. Validation performed: JavaScript syntax parsed and isolated mission handlers exercised for invalid and valid responses in all four fixture types; actual mobile rendering, touch/scroll/focus and end-to-end browser behavior remain unverified.

## Owner review iteration 06 — adaptive standings approved

Use different standings presentations by context: Peta shows own team emblem/name, points, rank and relevant leader context (when rules and visibility permit), with access to Skor; Skor uses a vertically scrollable ranked leaderboard with stable emblem/name/score rows and YOU badge; lobby uses responsive wrapping team tiles with connection state. Do not squeeze all teams into one horizontal row, nor infer a game capacity limit from UI width. Preview fixtures cover 2, 3, 5, 6 and 10 teams, with 6 selected initially. Preserve persistent tab navigation, semantic visibility and actual format-specific score/tie rules. The fixture uses shared competition ranks and a joint-lead label; no new tiebreak mechanic is approved. JavaScript syntax and isolated fixture rank, ordering, row count, own-team identification and shared-rank checks passed. Browser/mobile layout and touch behavior remain unverified. Nature palette approval is separate and still pending.

## Owner review iteration 07 — team roster lobby approved

Team overview uses a responsive wrapping grid of selectable team tiles with emblem, team name, member count, up to three avatar initials plus a +N overflow indicator, and own-team badge. Own team is selected initially. Selecting any visible team reveals its roster, distinguishing captain, member and current player. If selection disappears when fixture count changes, return to own team. The room/edition hero and waiting state preserve multiplayer game atmosphere. Profile images may be used if available and authorized; initials are the fallback. No Ready, Kick, Switch Team or Start Game actions added: actual roles, lifecycle, privacy and membership permissions govern production. The sample uses synthetic names only and supports 2/3/5/6/10 team fixtures; neither team size nor team count is a product limit. Syntax and isolated roster markup checks passed, including a six-member avatar overflow example. Browser rendering, focus and touch behavior remain unverified. Color approval remains separate.

## Owner review iteration 08 — dedicated Opening Cinematic Lab

The owner approved developing a separate opening lab with five beats: edition reveal, team introduction, mission briefing, game-start impact and settled gameplay handoff. The default sequence is 3.8 seconds; an optional, disabled-by-default 3-second count-in fixture extends it to 6.8 seconds. A real count-in must use authoritative timing, not hold up gameplay. Manual beat inspection and persistent briefing let players read the objective without racing the cinematic. Skip and reduced motion settle immediately; repeated play cancels prior timers. Production should trigger once on an authoritative start, not on reconnect, and keep the map/HUD usable. Blok M and Jakarta Transit are illustrative edition variants with 2/3/5/6/10-team reveals. Gameplay handoff is a synthetic visual preview linking to the map lab, not live navigation or a shared production component. The current nature palette remains provisional. Syntax and isolated state/timer checks passed for duration, team count, skip, replay cancellation, reduced motion, and edition switching. Actual browser/mobile rendering is unverified; cinematic timing and composition remain open to visual review.

## Owner review iteration 09 — cinematic loading screen approved

Supersedes the separate five-scene opening in iteration 08. Use a single persistent composition: edition artwork, compact participating-team overview with own team highlighted, objective, and preparation status. Reveal elements progressively within that screen, not as mandatory slides. The preview uses six visible team emblems plus +N overflow, not a capacity limit. Load the authoritative game session and essential map/landmark dependencies as applicable; never invent percentage completion or delay ready gameplay for animation. Prefer indeterminate progress when real progress is unknown. Skip and reduced motion suppress decoration but do not bypass readiness. On ready, gameplay is available immediately with a nonblocking GAME ON arrival accent; on failure, show recovery. Retry fixture switches from the simulated error to a normal successful attempt; production retry must actually reattempt failed dependencies. Do not reset the server timer, expose unauthorized information, or replay cinematic effects on reconnect. The demo has simulated normal (2.4s), already-ready, slow (8s), and failed-map scenarios, with progress shown as completed fixture tasks out of three. No live requests or actual asset loading occur. Syntax and isolated state/timer checks passed for normal/instant/slow, skip gating, failure/retry, reduced motion, stale timer cancellation, team overflow, and edition switching. Browser/mobile visuals and interaction still require review. Nature palette remains provisional.

## Owner review iteration 10 — dedicated post-game results lab

Replace the isolated Play finish button with a dedicated, directly linked Post-game Results Lab. The persistent results page contains outcome-aware hero, own-team final rank/score/objectives/session duration, scrollable ranked standings for every team, selectable team journey with elapsed-time objective timeline, and derived match highlights. The finish effect is a nonblocking accent on the hero; loss receives a respectful completion treatment rather than a false victory, and ties use shared-lead wording pending actual edition-specific winner resolution. Preview controls cover Blok M/Jakarta Transit, 2/3/5/6/10 teams, and win/loss/shared lead. The fixture derives all highlights from synthetic result rows and timelines; no live analytics, GPS route, distance, achievement/reward system or new game mechanics. Production must use authorized server-confirmed outcome/history, honest pending/error states, and actual scoring/visibility rules. Data must remain available without playing effects; skip/reduced motion suppress decoration and reconnect must not replay. Timing, layout, and example statistics are proposed presentation choices for owner visual review. JavaScript syntax and isolated fixture checks passed across 30 edition/count/outcome combinations, all selectable team timelines, selection fallback, nonblocking effect, skip and reduced motion. Actual browser/mobile rendering remains unverified. Nature palette remains provisional.
