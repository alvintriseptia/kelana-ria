# Skill provenance and selection

The three external-named skills are compact, modified adaptations of the inspected upstream material, not byte-for-byte vendored distributions. They are self-contained and need no upstream reference downloads, executable code, hooks, plugins or installer. The pinned source and original license are retained for audit and future manual updates. MIT and Apache-2.0 permit commercial use and redistribution subject to their terms. These licenses do not grant rights to unrelated third-party assets or trademarks.

| Local skill | Upstream revision and source | License |
| --- | --- | --- |
| emil-design-eng | [cdc447ac47ade70daa931b5134a56f9ba0b26e95](https://github.com/emilkowalski/skills/blob/cdc447ac47ade70daa931b5134a56f9ba0b26e95/skills/emil-design-eng/SKILL.md) | [MIT](../emil-design-eng/LICENSE.txt) |
| frontend-design | [e4bb5d960d87126ff3b3a8af1a104b7db67560ba](https://github.com/anthropics/skills/blob/e4bb5d960d87126ff3b3a8af1a104b7db67560ba/skills/frontend-design/SKILL.md) | [Apache-2.0](../frontend-design/LICENSE.txt), per-skill license |
| motion-design | [d77a9fc8cb371cab1ba5420df5bfd232cd14c9bb](https://github.com/LottieFiles/motion-design-skill/blob/d77a9fc8cb371cab1ba5420df5bfd232cd14c9bb/skills/motion-design/SKILL.md) | [MIT](../motion-design/LICENSE.txt) |

Changes: distilled reviewed animation decision, spring, component, performance, accessibility, visual composition, restraint, and choreography guidance. No upstream code samples or separate reference files copied; removed conversational format mandates, React-specific recipes, generic timing conflicts, mandatory ambient effects, and MCP/installer recommendations. Local game-ui timing, keyboard, reduced-motion, architecture and authoritative event rules take precedence. Anthropic NOTICE at root and skill directory was not found at the pinned revision.

## Optional guidance

- [Impeccable](https://github.com/pbakaus/impeccable/tree/d0a9235405a0e7878f6dc674679806d580fd5d8e): root Apache-2.0 inspected. Deferred: local design review and frontend-design cover the initial needs; full plugin/command suite not audited.
- [Vercel agent-skills](https://github.com/vercel-labs/agent-skills/tree/5a37a6329fbad3666c3207392a6a7c0110e92efb): root LICENSE lookup returned 404; per-skill terms and any external guideline dependencies not verified. No copy.
- [OpenAI game UI frontend](https://github.com/openai/plugins/blob/981b02c0c44058b595f3b4180002c3ae3c806d40/plugins/game-studio/skills/game-ui-frontend/SKILL.md) and [game playtest](https://github.com/openai/plugins/blob/981b02c0c44058b595f3b4180002c3ae3c806d40/plugins/game-studio/skills/game-playtest/SKILL.md): reviewed relevant HUD/playfield and browser QA guidance. No copy: existing local game UI and design review already cover these needs; per-skill redistribution terms not verified. Do not add 3D tooling for our 2D map game.

Revisit optional skills only if a specific unmet need justifies their context cost. Audit exact source, license, notices, references and commands before updating; never fetch or execute upstream material automatically.
