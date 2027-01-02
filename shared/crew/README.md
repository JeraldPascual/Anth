# Anth Crew Charters

Anth uses a **two-layer workflow**:

1. **Interactive Crew Layer (these charters):** Seven named specialist characters run inside your interactive AGY session or native subagents for clarification, design bakeoffs, auditing, shipping, and memory hygiene.
2. **Deterministic CLI Layer (`anth` on Bun):** Verifies code in isolated worktrees with real tests, scope checks, traces, and explicit approval gates.

Run `anth crew` to view the live roster, Portfolio palette accents, default model tiers, and local skill readiness. Run `anth crew --role <id>` to inspect a single charter.

## Roster

| ID | Character | Stage | Accent | Default Model Tier | Charter |
| --- | --- | --- | --- | --- | --- |
| `planner` | **Planner** | Clarify & Spec | `#00dfd8` (Petronas Teal) | Neon High / XHigh | [planner.md](planner.md) |
| `designer` | **Designer** | Architecture & Tickets | `#38efad` (Mint Teal) | Neon High / XHigh | [designer.md](designer.md) |
| `backend` | **Forge (BE)** | Backend Build | `#a855f7` (Electric Violet) | Helium Medium | [forge.md](forge.md) |
| `frontend` | **Pixel (FE)** | Frontend Build | `#5affb8` (Luminous Mint) | Helium Medium | [pixel.md](pixel.md) |
| `tester` | **Sentinel** | Audit & Plain Diff | `#c084fc` (Soft Lavender) | Neon Medium / High | [sentinel.md](sentinel.md) |
| `deployer` | **Pitstop** | Sign, PR & Clean | `#00a877` (Deep Petronas) | Helium Medium | [pitstop.md](pitstop.md) |
| `archivist` | **Archivist** | Memory & Learning | `#7e3cc9` (Deep Violet) | Neon Medium / High | [archivist.md](archivist.md) |

## Shared Rules Across All Characters

- Use plain, concise English with zero em dashes or en dashes.
- Never claim a task is done without real check output.
- Respect explicit human approval gates before commits, pushes, merges, or installs.
- Keep small one-file fixes in ordinary chat; use the full pipeline only when scope or risk warrants it.
