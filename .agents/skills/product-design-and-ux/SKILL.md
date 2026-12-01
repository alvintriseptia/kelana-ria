---
name: product-design-and-ux
description: Use for substantial player or creator journeys, information architecture, interaction contracts, navigation, and task recovery before visual design.
---

# Define behavior before pixels

Compact local adaptation of Magnus Hedemark's MIT-licensed product-design-and-ux skill. See [sources and licenses](../kelana-ria-design-system/ux-upstream.md).

1. Start with approved issue outcome, role, actual user task, evidence, constraints and open decisions. Mark assumptions; do not invent research, alter game rules or approve scope yourself.
2. Organize content by user goals and objects, not API or database structure. Identify what is visible, actionable, private, or unavailable to each role. Use existing Indonesian vocabulary and preserve established navigation unless change is approved.
3. Map the shortest complete journey from entry through observable outcome. For each decision, record precondition, available action, immediate acknowledgement, authoritative result, pending/empty/error/permission/expiry states, recovery and re-entry. Include handoff to another role only when required by the task.
4. Compare plausible interaction patterns by task effort, discoverability, accessibility, risk and reversibility. Remove redundant steps rather than hiding necessary information. Document why the selected pattern fits the task; do not create a speculative feature backlog.
5. Hand off a compact contract in the issue/PR: actor and goal; starting state; steps and visible outcomes; alternative and recovery paths; responsive/input behavior; data/permission boundary; measurable acceptance and open decisions. Use existing acceptance IDs and concept evidence, not a duplicate specification.
6. AI-assisted Studio: keep proposals distinct from saved/verified content, expose uncertainty and provenance, permit selective apply and undo, preserve draft work and field-verification gates. Revalidate permissions and state at execution; do not equate model output with confirmed truth.

Use [mobile PWA](../mobile-pwa/SKILL.md), [game UI](../mobile-pwa/game-ui.md) and approved Foundation/PRD constraints first. For implementation-level usability consult [ux-usability-foundations](../ux-usability-foundations/SKILL.md); for verification use [ux-journey-audit](../ux-journey-audit/SKILL.md) when applicable. Visual identity belongs to the [local design system](../kelana-ria-design-system/SKILL.md). No new mechanics, payment or admission behavior without owner approval.
