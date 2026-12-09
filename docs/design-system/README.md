# Game Experience Design System

Decision baseline · 2 December 2026 · DS01. Use the section for the surface being changed. [Iteration 10](https://github.com/alvintriseptia/kelana-ria/blob/b494340b2494b24444314ab0acfc06efe75d3604/docs/qa/game-experience-reference/experience-reference.html) supplies the visual composition and synthetic interactions. This specification resolves the subsequent owner color decision. The selected format, versioned pack and authorized server projection govern available actions, timers, ownership and results. [Reuse inventory](reuse.md) · [Reference review](https://github.com/alvintriseptia/kelana-ria/pull/390) · [Claim acceptance](../foundation/06-acceptance.md) · [Platform acceptance](../acceptance.md).

## Foundations

| Decision | Implementation contract |
|---|---|
| D1 · Game feel | Acknowledge each enabled press locally. Reserve spectacle for a consequential, confirmed event. Keep the objective legible outdoors. |
| D2 · Modern Competitive | Compose a strong focal object against quiet supporting space. Use geometric layers and directional accents. |
| D3 · Atmosphere | Bright surfaces for routine play. Use dark, high-contrast compositions for loading, major events and result heroes. |
| D4 · Shape | Angular frames, diagonal cuts and restrained depth. Use installed `augmented-ui` (pure CSS, 0 KB JS) driven by Kelana Ria tokens for chamfered HUD frames, cards, emblems and result panels rather than ad-hoc `clip-path` geometry. Give controls a visible pressed state and keep their complete rectangular 44×44 px hit area. |
| D5 · Type | Barlow Condensed for display titles, score and impact. DM Sans for instructions, conditions, names and recovery. Wrap labels and reserve space for variable values; use installed `number-flow` (`<number-flow>`) with `tabular-nums` for live rolling scores, ranks, timers and counts. |
| D13 · Edition identity | Share control anatomy, legibility, type roles, interaction, sound vocabulary and HUD placement. Vary edition art, pattern, emblem and accent. |
| D14 · Nature Green | Owner approved Forest #104A40 and Lime #D9F181 on 2 December 2026. Forest anchors primary actions with light text. Use lime with dark text for emphasis. Deep Navy #192B35, Warm Cream #F5F2E9 and Adventure Gold #EFC16C support the composition. Urban Coral #E95D3F is the superseded brand proposal. Validate actual foreground/background pairs, including focus and disabled states. |
| D15 · Assets | Use original or licensed geometric editorial illustration, SVG emblems and static objects with stylized depth. Record creator/source, license and permitted use alongside assets. Lazy-load edition art. |
| D16 · Experience levels | Functional Studio, settings and administration emphasize edits, save state and recovery. Expressive landing, catalog, marketplace and community can feature edition storytelling. Immersive lobby, game and results use the full hierarchy. Platform screens remain responsive, with desktop-first Studio authoring. |

Use foundation surface/ink/border/spacing/type roles beneath brand action/accent roles. Bind edition decoration separately. Team identity combines a stable emblem, label and color across surfaces. Semantic success, danger, unavailable, selection and focus retain independent shape/text cues even on a similarly colored team. Start with existing rulebook CSS tokens. Validate a second edition without changing these protected roles.

## Gameplay

| Decision / surface | Composition and state contract |
|---|---|
| D8 · Adaptive shell | Keep Peta, Kartu and Skor as persistent peers. Scroll each panel independently. Exploration prioritizes the board, a mission prioritizes its response, inspection prioritizes the card. Use the shared declarative `GameBottomSheet` (`apps/web/src/ui/GameBottomSheet.tsx`) for non-swipe, tab- and button-controlled contextual sheets over the board while keeping MapLibre mounted. Return focus and scroll to the initiating control. Preserve supported format-specific tools and role restrictions. |
| D9 · Standings | Peta shows own emblem/name and only authorized rank, score, timer and relevant leader context, with access to Skor. Skor lists all visible teams vertically, with aligned values, own-team badge and server ranks, including ties. Retire the equal-width all-team strip and the full-screen score overlay. |
| D10 · Map | Keep one mounted MapLibre board and camera, updating source data/markers in place. Quiet pastel streets and readable place labels sit beneath tactical objects. Keep selection and equivalent landmark actions available in the list fallback. |
| D11 · Landmarks | Compose objective silhouette, owner emblem, condition (e.g. lock/protection/cooldown), badge and selection outline only in legal combinations. Separate tentative target from committed owner. Settle to a stable readable marker after updates. |
| D11 · Cards | Use a scannable tactical grid, then dedicated inspection with actual effect, eligibility, costs, legal targets and explicit action. Back restores focus to the card. Card activation lives in Kartu. Category/art and state are separate. Capacity and slots follow the format. The earlier carousel is retired. |
| D11 · Acquisition and consumption | On a private offer, deal/reveal only visible faces. Keep selection editable until submit. Support replacement/decline/deadline only when offered. Pending preserves selection. On rejection explain recovery, on confirmation settle kept cards into the hand or remove the consumed card and update the actual target. Restore current offer/hand after lost acknowledgement. |
| D11 · Missions | Illustrated type/location, objective, ordered steps if relevant, supported response and one primary action. Map the current sanitized step to text/code, choice, photo or another supported input. Preserve input/capture during updates. Show pending, constructive rejection and permitted retry. A confirmed answer, claim right, ownership change and reward can be distinct events. |
| D11 · Competition | Ambient opponent news joins the feed. Own-team momentum can emphasize a rank change. A direct effect receives a compact actionable notice. Group simultaneous events, preserve input focus/camera and omit hidden identities, targets or cards. Final-stretch cues require real phase/time evidence. |

## Lifecycle

- **Team Roster Lobby.** Show edition artwork and room identity above a wrapping team grid. Each selectable tile has emblem, member count, a small avatar stack with +N overflow and own-team identification. Select own team initially and recover if selection disappears. Show authorized members, captain and current player with text plus visual cues. Use initials when authorized images are unavailable. Waiting and connectivity reflect actual lifecycle data. The preview grants no Ready, Kick, Switch Team or Start Game action.
- **Cinematic loading.** One composition replaces the five-scene opening/count-in. Progressively reveal edition identity, compact participating teams with overflow and own-team highlight, mission and genuine preparation state. Wait only for essential session and selected-mode dependencies. Use measurable task counts only where available, otherwise an indeterminate status. On failure name the failed dependency and retry it, retaining session and deadline. Skip cancels decoration. Already ready hands off immediately. A nonblocking GAME ON accent may play once on arrival. Reconnect restores current state.
- **Post-game.** One complete results view replaces the standalone victory sequence. While finalization is pending or unavailable, show status and recovery. A confirmed outcome determines win, respectful completion, shared result or other format-specific ending. Own-team summary, all final standings and selectable team journeys remain readable throughout the finish accent and with effects off. Render recorded objectives and only statistics/highlights derivable from authorized records. Omit missing metrics, show an empty history state and acknowledge exploration by every team. Never infer a route, winner or achievement from illustrative scores.

## Motion and feedback

D6 defines scope before duration. Keep the short input/offer transitions in the [event timing table](../../.agents/skills/mobile-pwa/game-ui.md). Longer accents can outlast semantic settlement. Use transforms and opacity, cancel stale sequences, announce the settled result outside the decorative overlay and deduplicate by confirmed event identity across hydration/reconnect. Keep installed gameplay UI libraries (`augmented-ui`, `number-flow`) route-split to gameplay/Lab chunks so `/catalog` cold load stays within budget and every surface retains an immediate reduced-motion static state.

| Level | Typical envelope | Anticipation → impact → follow-through → settlement |
|---|---|---|
| L1 · Local | 100–200 ms | Tactile button compresses, acknowledges input, releases, returns to resting or pending. |
| L2 · Context | 200–500 ms | Selected object lifts, sheet enters, spring decelerates, focus settles. The board stays still. |
| L3 · Event | 600–1500 ms | On confirmed claim, emphasize affected pin, swap ownership, ripple with short score delta if supported, leave emblem/status in place. |
| L4 · Scene | 2–4 s | On major confirmed outcome, layer edition art, kinetic hero and brief light sweep, then settle to readable results. Skip settles immediately. |

D7 uses bounded rings, geometric shards, directional streaks, stamp, light sweep and restrained shake. Reuse tactile/snappy for presses, sheet for panels, bouncy/dramatic sparingly for reveals and confirmed outcomes. Use one focal effect, clear queued decoration on cancellation or reduced motion. Keep timers, input, map, evidence capture and navigation available throughout. Avoid perpetual animation, particle fields and signals that urge players to rush in traffic.

D12 pairs an optional short click with local press, flip cue with reveal and impact pulse with committed results. Unlock sound after user gesture, detect capability and honor independent sound and vibration preferences. No exploration BGM. Muted, unsupported, interrupted and reduced-motion paths retain complete static feedback. Record provenance for audio as for art. See the [gameplay sound inventory](game-sound.md).

## Mobile acceptance

All game lifecycle screens use one portrait mobile composition. Center and cap the play surface on wider displays. A desktop-friendly Lab shell may surround the same phone viewport. No dedicated desktop gameplay controls or backlog. For changed paths capture 320×640, 390×844 and a larger phone. Require zero horizontal page overflow, 44×44 px interactive targets, visible focus, sufficient text/control contrast in outdoor light, safe-area insets and dynamic viewport height. Check long names, variable team and roster sizes, shared ranks and own-team identity. Fixture counts 2/3/5/6/10 exercise layouts without defining capacity.

Exercise keyboard entry/dismissal with the virtual keyboard open, screen reader status, independent scrolling above persistent navigation, resize and focus restoration. Check browser and installed PWA, reduced motion, lower-powered phone frame behavior, canceled/rapid/duplicate effects, retry and reconnect. Separate synthetic browser evidence from device and participant observations. Preserve catalog median LCP ≤2.5s, CLS ≤0.10 and cold transferred JS ≤100 KiB under the [existing profile](../../apps/web/qa/profile.mjs).

## Design Lab and delivery

D17. Start with an observable player decision and its recovery criteria. Build shared Preact components driven by authorized view data and callbacks. Only the internal Lab imports the deterministic fixture adapters and preview controls. Production adapters later import the same components. Keep the preview entry, fixtures, sound and heavy modules out of public entry graphs and service-worker precache.

Index previews by foundations/tokens, primitives, game objects and compatible states, motion/VFX, sound/haptics, edition themes and complete experiences. Each entry identifies component source, fixture, permissible action/result and relevant normal/loading/empty/error/disabled/reduced states. Provide static state selection and reset/replay without external services. Verify production manifests and cold-load measurements. No parallel mock UI implementation.

| Delivery boundary | Acceptance |
|---|---|
| #386 · Board to mission | Persistent HUD/map/dock, own-team context, tactical marker and fallback, briefing and supported response through pending, rejection and confirmed feedback. |
| #387 · Hand and competition | Extend that same path with actual offer semantics, inspection, consumption, Skor, prioritized notices, effects and optional cues. Preview a second edition. |
| [#391 · Entry](https://github.com/alvintriseptia/kelana-ria/issues/391) and [#392 · Results](https://github.com/alvintriseptia/kelana-ria/issues/392) | Each follows #386 in its own internal PR. Entry delivers lobby + readiness. Results delivers final standings + recorded journeys. Collect both alongside #387 for #388. |
| #388 · Owner gate | Present exact interactive Lab revision, fixture instructions, mobile comparisons, behavior results, limits and open defects. Record explicit acceptance or revisions per reviewed surface. Only then wire accepted components to live adapters and regress normal entry points. Routine changes inside accepted patterns use ordinary review. |

Consult the reuse inventory once per affected surface. Keep issue packets short, link the applicable section, and use existing Factory telemetry only for observed measurements. Independent gameplay rules, security, release and Studio work retain their existing gates.
