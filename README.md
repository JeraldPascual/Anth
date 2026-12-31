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
flowchart LR
    Prefs[Personal preferences and skills] --> AGY[AGY implements]
    Owner[Approved task and budgets] --> Anth[Anth controller]
    Anth --> AGY
    AGY --> Scope[Scope, Git and test checks]
    Scope -->|fail within budget| Anth
    Scope -->|limit or drift| Stop[Blocked for inspection]
    Scope -->|pass| Review[Needs review]
    Review --> Accept[Human acceptance]
```

## Typical workflow

1. **Clarify the goal** — give your goals in chat, or run `grill-me` to settle open design choices.
2. **Spec and decompose** — turn the agreed behavior into a spec and measurable tickets (`to-spec` → `to-tickets`).
3. **Approve and launch** — approve the tickets, then tell the agent to turn them into `tasks.json` and run `anth run` (with `--approve`).
4. **Verify and review** — Anth runs fresh attempts, checks file/Git scope and real tests itself, retries within limits, and stops at `needs_review` for human inspection and `anth accept`.

Tiny one-line edits skip the controller and stay in normal chat.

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

# Optional: isolate a parallel queue onto a new linked Git worktree
anth spawn --project "../my-project" --branch feature/example --dry-run
anth spawn --project "../my-project" --branch feature/example --tasks "../my-project/tasks.json" --run --approve

# Run in the current checkout (traces save automatically on failure; pass --trace for always)
anth run --project "../my-project" --tasks "../my-project/tasks.json" --branch fix/example --approve --trace
anth status --project "../my-project" --format json
anth report --project "../my-project" --format markdown
anth accept --project "../my-project" --approve
```

## Key commands

| Command | What it does |
| --- | --- |
| `doctor` | Checks local runtime, PATH, execution policy, and AGY flags |
| `install` / `update` / `uninstall` / `repair` | Manages the seven owned files with dry-run, hash checks, backups, and rollback |
| `policy` | Views or updates the private local execution policy (`~/.anth/execution.json`) |
| `init` | Creates or approves `.anth-project.json` at the enclosing Git worktree root |
| `plan` | Compiles local Markdown tickets into a validated v1 `tasks.json` draft (preview by default; `--out` requires `--approve`) |
| `spawn` | Creates an isolated linked Git worktree for a parallel branch/queue (`--run` launches `run` inside it) |
| `verify` | Runs required project checks deterministically without invoking a model |
| `run` / `resume` | Executes or resumes an approved task queue within saved limits (supports `--trace [off\|on-failure\|always]`, default `on-failure`) |
| `status` / `report` | Reads canonical run state (`status --format json`) or exports derived JSON/Markdown/CSV reports with trace metadata |
| `accept` | Records separate human acceptance after checks pass |

## Current status and honest limits

- **Validated on Windows CI:** 106 native Bun tests across 9 files covering installer safety, Git HEAD/index drift detection, persisted proof validation, verifier process recovery, bounded correction loops, redacted trace auditing, post-compaction recovery, deterministic ticket compilation, isolated worktree spawning, and metadata-only reporting. See [evaluation/README.md](evaluation/README.md) and [evaluation/summary.md](evaluation/summary.md).
- **No free lunch on tiny tasks:** In three paired comparisons on small tasks, both direct AGY and Anth-managed AGY passed on the first attempt, and direct AGY was faster in all three. Use the controller for scope guardrails, verification proof, and recovery — not trivial one-line edits.
- **Scope boundaries:**
  - Serial execution per worktree (use `anth spawn` to isolate parallel queues onto separate linked Git worktrees and branches).
  - No OS-level terminal sandbox on the tested Windows build; elevated unsandboxed execution requires an explicit local opt-in (`anth policy --allow-elevated --execution unsandboxed`) and defaults to blocked/supervised for new installations.
  - Deterministic ticket-to-queue compilation (`anth plan --tickets <path>`) requires explicit path boundaries in tickets (or `--paths`) and does not infer wildcards from prose.
  - Headless AGY calls do not archive raw transcripts by default; redacted, deduplicated tool-call traces (`<= 256 KiB`) are saved under `<git-dir>/anth/traces/` on failure (default) or when `--trace` is passed.
  - Tested on Windows only; Linux/macOS and second-device restoration are not yet verified.

## Repository layout

| Path | Owns |
| --- | --- |
| [anth.mjs](anth.mjs) | CLI entry point and safe owned-file installer |
| [lib/](lib/) | Controller loop, verifier, Git fingerprinting, AGY adapter, traces, plan compiler, worktree spawner, process/lock safety, policy, events, reports |
| [shared/](shared/) | Portable preferences and `/anth` startup skill |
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
