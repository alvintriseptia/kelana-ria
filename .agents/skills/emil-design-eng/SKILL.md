---
name: emil-design-eng
description: Use for detailed UI interaction polish, interruptible transitions, springs, gesture feedback, and animation performance.
---

# Interaction craft (Kelana Ria adaptation)

Adapted from Emil Kowalski's MIT-licensed design engineering skill; see [provenance and licenses](../kelana-ria-design-system/upstream.md). This is a compact project-specific adaptation, not the complete upstream skill. Follow [game UI](../mobile-pwa/game-ui.md) for the actual motion engine, timings and keyboard/reduced-motion requirements.

- Ask why motion exists: spatial continuity, acknowledgement, state explanation or avoiding abrupt transitions. Remove motion that adds friction to repeated operations. Reserve expressive feedback for meaningful game outcomes.
- Keep presses brief and subtle (a slight scale or inset), preserve target size and visible focus. An anchored popover grows from its trigger; a centered dialog stays centered. Prefer a small scale change plus opacity over disappearing to a point. Hover effects must not be the only indication of state.
- Use decelerating entries for immediate response and controlled easing for travel. Reuse the existing motion presets. Prefer interruptible transitions or springs for rapid toggles and reversals; avoid bouncing every surface. Do not import React-specific examples into Preact.
- Prioritize transform and opacity; avoid animating layout properties or updating inherited CSS variables on large subtrees per frame. Inspect compositor/main-thread costs rather than assuming hardware acceleration. Use existing helpers and scoped CSS/DOM effects; remove listeners, timers and running animations on cleanup.
- Test rapid taps, mid-animation reversal, keyboard, reduced-motion changes and touch without hover. Confirm the control remains usable and the final state matches authoritative state. Check the same fixture and device profile before/after; include a short trace when behavior cannot be evaluated from stills.
- For review, describe each defect with before, after and reason; prioritize user-visible problems and fix only in-scope changes. Follow the repository PR evidence format rather than any upstream conversation or formatting instructions.
