---
name: motion-design
description: Use for expressive, coordinated game animations, card reveal and confirmed result feedback; plan timing and choreography before implementation.
---

# Motion direction (Kelana Ria adaptation)

Adapted from LottieFiles' MIT-licensed motion-design skill; see [provenance and licenses](../kelana-ria-design-system/upstream.md). This is a compact local adaptation, not the complete upstream reference library. No Creator MCP, Lottie runtime or asset export is required.

- Specify the emotional intent, what changes, and the main moving element. Give the sequence a small narrative: initial state → action → resolution. The player must understand the result with or without motion.
- Choose the motion personality from the existing Kelana Ria surface: playful/tactile for game feedback, quiet/functional for repeated Studio editing. Reuse the existing spring and timing presets and the [game UI event matrix](../mobile-pwa/game-ui.md), not generic duration or overshoot tables.
- Stage the meaningful element first; add at most a small supporting accent if it clarifies the result. Use short stagger for card offers and settle quickly; allow input throughout. Ambient animation is optional and normally omitted on interactive maps and gameplay.
- For a draw: source/deck → ordered reveal → visible choice → pending confirmation → kept cards enter the hand only after server acknowledgement. For claims: accepted result → affected pin/state changes → bounded celebration and score delta. For errors: retain valid input and present an actionable message.
- Favor transform/opacity, bounded particles, short movement, and predictable spatial relationships. Do not use motion to conceal a state change or to suggest unconfirmed success; never expose private information. Honor immediate static equivalents, keyboard and reduced-motion preferences.
- Review the actual sequence, final state, interruption, duplicate events and cleanup. Record trace or screenshots and any performance regression with comparable settings; never claim visual or field evidence that was not observed.
