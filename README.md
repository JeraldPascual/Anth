```text
┌─────────────────────────────────────────────────────────────────┐
│    ___    _  _   _____   _  _                                   │
│   / _ \  | \| | |_   _| | || |  Windows harness for AI agents   │
│  /_/ \_\ |_|\_|   |_|   |_||_|  Portable skills · Bounded runs  │
└─────────────────────────────────────────────────────────────────┘
```

A lightweight, dependency-free Windows harness for AI coding agents. Anth pairs **portable preferences and startup skills** with a **bounded task controller** that verifies agent edits against real project checks, enforces scope and Git boundaries, and recovers cleanly from interruptions.

**Plain JavaScript on Bun. PowerShell or Git Bash. No package dependencies, Docker, WSL, or cloud services required.**

```mermaid
flowchart TD
    Planner["Planner: clarify & spec (grill-me, to-spec)"] --> Designer["Designer: arena & tickets (to-tickets, anth plan)"]
    Designer --> Spawn["anth spawn --link-deps (optional isolated worktree)"]
    Spawn --> Run["Anth controller: anth run --approve"]
    Run -->|"role: backend"| Forge["Forge (BE): backend & security boundaries"]
    Run -->|"role: frontend"| Pixel["Pixel (FE): UI tokens, a11y & anti-slop"]
    Forge --> Checks{"Scope, Git & real project checks"}
    Pixel --> Checks
    Checks -->|"fail within budget (trace saved)"| Run
    Checks -->|"limit or drift (trace saved)"| Blocked["Blocked for inspection (anth trace)"]
    Checks -->|pass| Sentinel["Sentinel: audit & plain diff (ponytail-review, vibe-security, unslop)"]
    Sentinel --> Accept["Human approval & anth accept --approve"]
    Accept --> Pitstop["Pitstop: signed commit, PR, CI, anth clean & docsHint"]
    Blocked -.-> Archivist["Archivist: post-compact recovery & anth reflect"]
    Pitstop -.-> Archivist
    Archivist -.->|"structural checks & rules"| Run
```

## Typical workflow

1. **Planner clarifies and specs:** give your bullet points in chat; Planner asks frontier questions (`grill-me`) if anything is vague, then turns settled decisions into a spec (`to-spec`).
2. **Designer compares and slices:** Designer explores tradeoffs (`arena` when needed), writes numbered local tickets tagged `backend` or `frontend` (`to-tickets`), and compiles a validated `tasks.json` (`anth plan --tickets <path> --dry-run` then `--out ... --approve`).
3. **Forge (BE) and Pixel (FE) build inside Anth:** for parallel work or a dirty main checkout, launch `anth spawn --branch feature/<name> --link-deps --run --approve`; otherwise `anth run --approve`. Anth routes backend vs. frontend prompts, runs real checks outside the model, retries within limits, and saves failure traces automatically.
4. **Sentinel audits and explains:** once Anth stops at `needs_review`, Sentinel reviews the diff for bloat (`ponytail-review`), security issues (`vibe-security`), and prose/UI slop (`unslop`), then explains before-and-after behavior plainly (`/bro`).
5. **Pitstop ships and cleans up:** after you approve (`anth accept --approve`), Pitstop handles signed commits, PR descriptions (`pocock:pr`), CI checks, `anth clean`, and doc-sync reminders (`docsHint`).
6. **Archivist keeps memory sharp:** after `/compact` or auto-compaction, Archivist re-grounds with `AGENTS.md`, `docs/HANDOFF.md`, `.anth-project.json`, and `anth status --format json`. After runs with failures, `anth reflect` mines saved traces to propose structural checks first and short `Rule | Enforced by` entries last.

Tiny one-line edits skip the controller and stay in normal chat. You don't have to memorize the flags; approve the gates in plain English and the agent runs them for you.

## Meet the Anth crew

Anth uses a two-layer setup: seven named specialist characters run interactively for planning, design tradeoffs, auditing, shipping, and memory hygiene, while the Bun CLI enforces real checks, worktrees, and traces. Run `anth crew` to view the live roster and installed skill readiness in your terminal, or `anth crew --role <id>` to inspect a single charter under [shared/crew/](shared/crew/README.md).

![Anth seven-character crew roster styled in dark plum, Petronas teal, and royal violet](assets/crew/anth-crew.svg)

| Character | Badge | Stage | Accent | Default Model | Charter |
| --- | --- | --- | --- | --- | --- |
| **Planner** | `[◉_◉]` | Clarify & Spec (`grill-me`, `to-spec`, `bro`) | `#00dfd8` | Neon High / XHigh | [planner.md](shared/crew/planner.md) |
| **Designer** | `[◇_◇]` | Architecture & Tickets (`arena`, `to-tickets`, `anth plan`) | `#38efad` | Neon High / XHigh | [designer.md](shared/crew/designer.md) |
| **Forge (BE)** | `[▪_▪]` | Backend Build (`tdd`, `backend-rules`, `vibe-security`) | `#a855f7` | Helium Medium | [forge.md](shared/crew/forge.md) |
| **Pixel (FE)** | `[✦_✦]` | Frontend Build (`frontend-rules`, `better-*`, `impeccable`) | `#5affb8` | Helium Medium | [pixel.md](shared/crew/pixel.md) |
| **Sentinel** | `[=◉=]` | Audit & Plain Diff (`ponytail-review`, `vibe-security`, `unslop`) | `#c084fc` | Neon Medium / High | [sentinel.md](shared/crew/sentinel.md) |
| **Pitstop** | `[▸_◂]` | Sign, PR, CI & Clean (`pocock:pr`, `anth clean`, `docsHint`) | `#00a877` | Helium Medium | [pitstop.md](shared/crew/pitstop.md) |
| **Archivist** | `[◎_◎]` | Post-Compact Recovery & Brainmaxxing (`reflect`, `correct`, `recall`) | `#7e3cc9` | Neon Medium / High | [archivist.md](shared/crew/archivist.md) |

## Why Anth

Coding agents can write code fast, but prompts alone cannot prove a change passes tests, stayed inside approved files, or avoided unauthorized Git commits. Anth fills that gap without turning every small edit into ceremony:

- **Small edits stay in normal chat** — global preferences and the `/anth` startup skill give agents consistent context across projects and tools.
- **Bigger or riskier tasks use the controller** — you approve a task queue, allowed paths, real check commands, and hard budgets (attempts, invocations, timeout, optional observed-token cap). Anth runs a fresh agent attempt, executes the checks itself outside the model, feeds failures back within budget, and stops at `needs_review` for human acceptance.
- **Git-local state, zero engine duplication** — projects only get a small `.anth-project.json` check contract. Run state lives privately in the worktree's Git metadata (`<git-dir>/anth/`), never copied into every repository.

## Quick start

Install [Bun](https://bun.sh/), Git, and your chosen coding agent separately. Tested on Windows with Bun `1.4.5`, Git `2.55.0.windows.5`, and AGY CLI `1.6.4`.

```bash
bun anth.mjs doctor
bun anth.mjs install --dry-run
bun anth.mjs install
```

Installation copies seven owned files under your user home directory (managed by a SHA-256 manifest with automatic backups and conflict refusal):

| Destination | Purpose |
| --- | --- |
| `.codex/AGENTS.md` | Codex preferences and checkout references |
| `.copilot/instructions/anth.instructions.md` | Copilot preferences and checkout references |
| `.agents/skills/anth/SKILL.md` | Startup skill for Codex and AGY |
| `.copilot/skills/anth/SKILL.md` | Copilot startup skill |
| `.gemini/config/rules/anth.md` | AGY personal rule (`always_on`) |
| `.anth/bin/anth` and `.anth/bin/anth.cmd` | Git Bash and Windows launchers |

To run `anth` from any directory, add `%USERPROFILE%\.anth\bin` to your **User PATH** and reopen your terminal. Anth never edits `PATH`, shell profiles, global agent settings, or credentials.

## Using the controller

Initialize a Git repository once when you want managed verification or bounded task batches:

```bash
anth init --project "../my-project" --dry-run
anth init --project "../my-project"
# Review .anth-project.json (commands, protectedPaths, signingRequired)
anth init --project "../my-project" --approve-checks
anth verify --project "../my-project"
```

Run an approved task queue (see [docs/execution.md](docs/execution.md) for the queue schema and budgets):

```bash
# Optional: compile local Markdown tickets into a validated tasks.json
anth plan --project "../my-project" --tickets "../my-project/.scratch/feature/issues" --dry-run
anth plan --project "../my-project" --tickets "../my-project/.scratch/feature/issues" --out "../my-project/tasks.json" --approve

# Optional: isolate a parallel queue onto a new linked Git worktree, inspect, or clean it up
anth spawn --project "../my-project" --branch feature/example --link-deps --dry-run
anth spawn --project "../my-project" --branch feature/example --tasks "../my-project/tasks.json" --link-deps --run --trace --approve
anth worktrees --project "../my-project"
anth clean --project "../my-project" --branch feature/example --dry-run

# Run in the current checkout (traces save automatically on failure; pass --trace for always)
anth run --project "../my-project" --tasks "../my-project/tasks.json" --branch fix/example --approve --trace
anth status --project "../my-project" --format json
anth report --project "../my-project" --format markdown
anth trace --project "../my-project" --last
anth accept --project "../my-project" --approve
```

## Key commands

| Command | What it does |
| --- | --- |
| `doctor` | Checks local runtime, PATH, execution policy, and AGY flags |
| `crew` | Displays the seven-character Anth crew roster, Portfolio accent palette, model tiers, charters, and live local skill readiness (`--role <id>`, `--format text\|json`, `--no-color`) |
| `install` / `update` / `uninstall` / `repair` | Manages the seven owned files with dry-run, hash checks, backups, and rollback |
| `policy` | Views or updates the private local execution policy (`~/.anth/execution.json`) |
| `init` | Creates or approves `.anth-project.json` at the enclosing Git worktree root |
| `plan` | Compiles local Markdown tickets into a validated v1 `tasks.json` draft, supporting optional `Role` (`backend`, `frontend`, `fullstack`, `review` or aliases `forge`, `pixel`, `sentinel`) and `Model` metadata (preview by default; `--out` requires `--approve`) |
| `spawn` | Creates an isolated linked Git worktree for a parallel branch/queue (`--link-deps` links `node_modules`; `--run` launches `run` inside it, supporting `--trace`) |
| `worktrees` / `clean` | Lists all Git worktrees with read-only Anth status (`worktrees`), or safely removes a linked worktree while preserving its Git branch (`clean --approve`) |
| `verify` | Runs required project checks deterministically without invoking a model |
| `run` / `resume` | Executes or resumes an approved task queue within saved limits (role-tailored prompts + per-task model fallback overridden by `--model`; supports `--trace [off\|on-failure\|always]`, default `on-failure`) |
| `status` / `report` / `trace` / `reflect` | Reads canonical run state (`status --format json`), exports derived reports (`report`), displays a readable trace (`trace [--last]`), or mines traces for recurring structural checks and post-compaction readiness (`reflect`) |
| `accept` / `archive` | Records separate human acceptance after checks pass (`accept --approve`), or safely retires a stale/finished run to `run-<id>.json` (`archive --approve`) |

## Current status and honest limits

- **Validated on Windows & Linux CI:** 133 native Bun tests across 14 files (plus observed-artifacts check) running on both `windows-latest` and `ubuntu-latest`, covering installer safety, Git HEAD/index drift detection, persisted proof validation, verifier process recovery, bounded correction loops, redacted trace auditing/viewing, post-compaction recovery, deterministic role-aware ticket compilation and execution (`crew`, `plan`, `run`), read-only brainmaxxing trace reflection (`reflect`), isolated worktree spawning/lifecycle cleanup (including `--link-deps` safe linking/unlinking), large-repo preflight warnings (`> 10,000` files), stale run archiving, doc-drift hints, and metadata-only reporting. See [evaluation/README.md](evaluation/README.md) and [evaluation/summary.md](evaluation/summary.md).
- **No free lunch on tiny tasks:** In three paired comparisons on small tasks, both direct AGY and Anth-managed AGY passed on the first attempt, and direct AGY was faster in all three. Use the controller for scope guardrails, verification proof, and recovery — not trivial one-line edits.
- **Scope boundaries:**
  - Serial execution per worktree (use `anth spawn` to isolate parallel queues onto separate linked Git worktrees and branches).
  - No OS-level terminal sandbox on the tested Windows build; elevated unsandboxed execution requires an explicit local opt-in (`anth policy --allow-elevated --execution unsandboxed`) and defaults to blocked/supervised for new installations.
  - Deterministic ticket-to-queue compilation (`anth plan --tickets <path>`) requires explicit path boundaries in tickets (or `--paths`) and does not infer wildcards from prose.
  - Headless AGY calls do not archive raw transcripts by default; redacted, deduplicated tool-call traces (`<= 256 KiB`) are saved under `<git-dir>/anth/traces/` on failure (default) or when `--trace` is passed.
  - Tested on Windows (local + CI) and Linux (`ubuntu-latest` CI); macOS and second-device restoration are not yet verified.

## Repository layout

| Path | Owns |
| --- | --- |
| [anth.mjs](anth.mjs) | CLI entry point and safe owned-file installer |
| [lib/](lib/) | Controller loop, verifier, Git fingerprinting, AGY adapter, traces, plan compiler, worktree spawner, process/lock safety, policy, events, reports |
| [shared/](shared/) | Portable preferences, `/anth` startup skill, and the seven crew charters ([shared/crew/](shared/crew/README.md)) |
| [assets/](assets/) | Portfolio-themed SVG crew roster banner for docs |
| [templates/](templates/) | Optional project instruction, README, session-start, and post-compaction hook templates |
| [tests/](tests/) | Native Bun fixture and regression suites |
| [evaluation/](evaluation/) | Model-free fixture runner, sanitized historical evidence, and generated charts/reports ([index](evaluation/README.md)) |
| [docs/](docs/) | Architecture, workflow, execution, skills, and development docs ([index](docs/README.md)) |

Run the test suite locally with:

```bash
bun test --timeout 30000
```

## Contributing & License

Small changes use ordinary branches and PRs (`feature/<name>` or `fix/<name>`); run `bun test --timeout 30000` before proposing safety-sensitive changes. Keep credentials, raw histories, and local paths out of public files.

Continuing development in a fresh agent session? Start with [AGENTS.md](AGENTS.md) and [docs/HANDOFF.md](docs/HANDOFF.md).

Licensed under the [MIT License](LICENSE).
