---
name: game-rules
description: Use for changes to edition validation, server-side session transitions, clocks, claims, hidden information, clues or scoring.
---

# Exercise the relevant acceptance scenarios

For Claim the City, read the targeted [Foundation specifications](../../../docs/foundation/README.md), [C-series scenarios](../../../docs/foundation/06-acceptance.md#scenarios) and applicable [approved decisions](../../../docs/foundation/05-decision-log.md#approved-owner-decisions) in Foundation v1.1. Resolve [remaining scoped details](../../../docs/foundation/05-decision-log.md#remaining-technical-and-field-questions) where they affect the issue. Build the MVP first and use it to assess community interest. Use the [PRD and acceptance ownership index](../../../docs/acceptance.md) for Hide & Seek and shared requirements. The [transition inventory](../../../docs/qa/claim-foundation-transition.md) identifies prototype evidence.

Identify the actor, public and private inputs, server receipt time, phase and expected committed events. Use a deterministic clock, fixed editions and controlled locations. Keep engines generic and rule-based. Author official games as validated `RulebookPack` and `GeoSnapshot` assets using the same schema and pre-publish validator as creator packs.

Run the rule or session tests for the changed transition. Include submissions immediately before and exactly at the deadline, duplicate action IDs, a lost acknowledgment and reconnect after a rival acts. For Claim, exercise captain authorization, one owner per landmark, preservation of discoveries and authorized team views as relevant to the cited scenarios. For Hide & Seek, inspect the seeker payload during briefing, head start and reconnect, verify reset of private state on role swap and compare both clients' terminal state.

In the PR, link acceptance IDs to commands and observed results. Use the canonical rules to explain the outcome. Record any unresolved semantics against their owner decision gate. Real-world route feasibility and balance require field evidence.
