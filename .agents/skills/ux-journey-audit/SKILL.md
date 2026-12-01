---
name: ux-journey-audit
description: Use for UX or usability audits, critical user journey verification, onboarding playtests and observed task completion or recovery checks.
---

# Verify journeys, not just controls

Compact local adaptation of carlsz's MIT-licensed ux-agent-skills usability/critical-journey guidance. See [sources and licenses](../kelana-ria-design-system/ux-upstream.md). Use existing issue acceptance criteria and committed Playwright harness, not a second plugin, report tree or test stack.

## Scope and evidence

Define actor, starting fixture, goal and success evidence using approved acceptance IDs. List steps with observable outcomes, including a relevant error/recovery path. Use synthetic rooms/drafts/accounts and label simulated location; never mutate live data or enter real credentials/payments. Preserve private information boundaries.

Prefer actual browser replay on the in-scope route with existing QA commands. Inspect initial state, critical decisions, pending, completion and recovery. Use screenshots or traces for important visual states, DOM/accessibility checks for semantics and source locations when useful. Exercise relevant mobile and Studio sizes, pointer/keyboard and reduced motion. Check the task outcome, not merely whether a click succeeded.

If only source or approved prototype is available, label observations static or prototype-only; runtime behavior remains unverified. Record skipped steps and reasons. No unexecuted journey counts as passed. Real participant observations require actual authorized participation; synthetic tests and expert heuristic evaluations are not field research or WCAG certification.

## Report and prioritize

Record revision, mode (static, synthetic browser, live authorized test, field), fixture, scope, commands, viewport and evidence links. Summarize journeys passed/attempted/skipped and verified steps. For each distinct finding include:
- Actor/task, reproduction, expected and observed outcome.
- Evidence or explicit unverified hypothesis, relevant heuristic (status visibility, real-world language, user control, consistency, error prevention/recovery, recognition, efficiency, minimalism, help, accessibility).
- Impact/likelihood/persistence; priority: P0 task blocked without workaround or critical boundary violation; P1 serious impediment or required acceptance failure; P2 usable workaround; P3 minor friction.
- Concrete recommendation, scope and regression check. Separate findings from product decisions requiring owner approval.

Deduplicate findings. Use issue/PR evidence and existing Factory gates; an audit-only issue reports findings rather than silently implementing scope changes. In implementation work fix in-scope acceptance failures and rerun affected journeys. Do not hide unresolved or skipped checks. Follow [delivery skill](../github-delivery/SKILL.md), [mobile PWA](../mobile-pwa/SKILL.md), and [local design system](../kelana-ria-design-system/SKILL.md).
