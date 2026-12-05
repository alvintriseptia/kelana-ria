---
name: kelana-ria-design-system
description: Use for substantial player or Studio visual design, motion, and visual review. Establish the approved Kelana Ria visual hierarchy, reusable UI patterns, and rendered evidence.
---

# Design for exploration, not a generic dashboard

Use the [canonical foundations](../../../docs/design-system/README.md#foundations) for visual roles and Studio/platform profiles. Load only the [gameplay](../../../docs/design-system/README.md#gameplay), [lifecycle](../../../docs/design-system/README.md#lifecycle), [motion](../../../docs/design-system/README.md#motion-and-feedback) section needed for the task. Find existing components in the [reuse inventory](../../../docs/design-system/reuse.md). Use earlier prototypes for regression examples. Follow [mobile QA](../mobile-pwa/SKILL.md) and [interaction behavior](../mobile-pwa/game-ui.md). Studio retains its [workspace concept](../../../docs/qa/studio-concept/README.md).

For substantial behavior changes, resolve the task, navigation, states and
recovery using [product design and UX](../product-design-and-ux/SKILL.md) before
visual composition. Use [usability foundations](../ux-usability-foundations/SKILL.md)
for action clarity and [UX journey audit](../ux-journey-audit/SKILL.md) for actual
task verification when selected by issue scope.

## Visual contract

- Player: illustrated city exploration board, clear objective and current state, map-first composition, compact HUD, contextual sheet and stable dock. Use the existing pastel map, landmark tokens, card art and state shapes. Never convey ownership or eligibility by color alone. Keep names, roles, timers and card choices data-driven.
- Installed player UI primitives: prefer `augmented-ui` (CSS-only, bound to Kelana Ria palette tokens—never cyberpunk defaults) for D4 chamfered HUD frames, cards, emblems and hero panels while preserving full 44×44 px rectangular hit areas; use `number-flow` (`<number-flow>` native web component in Preact JSX) with `Barlow Condensed` and `tabular-nums` for live rolling scores, ranks, timers and counts; use the shared declarative `GameBottomSheet` (`apps/web/src/ui/GameBottomSheet.tsx`, no swipe-to-dismiss gestures) for contextual sheets over or docked beneath the mounted MapLibre board. Keep `augmented-ui` and `number-flow` scoped to gameplay/Lab routes and excluded from `/catalog` cold load and `sw.js` precache.
- Studio: task-focused authoring workspace, not gameplay chrome. Desktop/tablet map plus scrollable contextual inspector; usable complete workflow on phones. Keep the map mounted, staged edits, focus, selection and authoritative save state. One prominent action per decision region; secondary actions must not compete.
- Inspect current CSS variables, shared primitives and artwork before changing them. Reuse the existing type scale, spacing rhythm, palette, elevation and component states; document any proposed token change with a rendered comparison. Do not introduce an unrelated typeface, color system or asset pack. Use readable contrast and text wrapping for outdoor light and long city-independent names.
- Avoid a grid of identical dashboard cards, same-emphasis actions, gratuitous gradients, perpetual background motion and text-heavy instructions. Static composition must be coherent without animation. Use intentional illustration, spacing and state labels to communicate the task.

## Motion contract

Use existing game-motion helpers and their snappy, tactile, bouncy, dramatic and sheet presets alongside installed `number-flow` (numeric transitions) and the declarative `GameBottomSheet` (tap/Escape-controlled without swipe-to-dismiss). Refer to the event timing table in game-ui.md; it overrides external timing suggestions. Press acknowledges input only; pending is explicit; success, ownership, points and rewards follow the committed server event. One meaningful focus per sequence, bounded decorative accents, no interaction-blocking stagger. Immediate semantic state and equivalent keyboard/reduced-motion paths are required. No duplicate FX on hydration/reconnect, map remount, persistent animation loops or unapproved new runtime libraries beyond the installed player UI stack. Landing GSAP remains landing-only.

## Delivery and review

1. Identify the user's decision and approved reference; inspect current rendered state and reusable primitives.
2. For substantial redesign, storyboard the normal and recovery path and preview the actual shared components in the internal Design Lab. Identify intentional hierarchy, content, and token changes before implementing.
3. Use the relevant adapted external skill only when needed: [frontend-design](../frontend-design/SKILL.md) for composition, [emil-design-eng](../emil-design-eng/SKILL.md) for interaction craft, [motion-design](../motion-design/SKILL.md) for coordinated game feedback.
4. Compare the same fixture and viewport before/after, including reduced motion; inspect real rendered screenshots and a meaningful interaction trace. Check 390×844 and 320×640, plus affected Studio desktop/tablet sizes; test touch, focus, keyboard, failures, and reconnect where applicable. Preserve the existing cold-load budget, private information and map lifecycle.
5. Report concrete visual/behavior differences, exact tests, and remaining defects. Distinguish prototype/synthetic evidence from live and field evidence. If browser execution is unavailable, mark it unverified; do not substitute code inspection for visual verification.

Use the delivery skill's required checks. Do not expand scope into unrelated screens or mechanics.
