# Developing Anth

Begin with [HANDOFF.md](HANDOFF.md). This file is a reference for development commands, evidence and AGY transition; [workflow.md](workflow.md) owns methodology, [execution.md](execution.md) owns run/recovery procedures, and [roadmap.md](roadmap.md) owns proposed continuation tasks.

## Command reference

Use `bun anth.mjs` from the checkout, or the quoted absolute entry-point path from elsewhere. The optional installed `anth` launcher forwards to that same file. Current parsing is in [anth.mjs](../anth.mjs), [commands.mjs](../lib/commands.mjs) and [policy.mjs](../lib/policy.mjs); inspect those before adding arguments.

| Command | Implemented arguments and behavior |
| --- | --- |
| `--help`, `--version` | Usage / `0.1.0-local` identity; no package install |
| `doctor` | Optional `--destination DIR`; local diagnostics, private paths in terminal only |
| `crew` | Optional `--role ID`, `--format text\|json`, `--no-color`, `--destination DIR`; read-only seven-character crew roster, Portfolio accent palette, default model tiers, charters, and live local skill availability |
| `install`, `update`, `uninstall` | `--dry-run`, `--destination DIR`; owned hashes, conflicts, backups; no settings-file replacement |
| `repair` | Same preview/destination options plus `--clear-stale-lock`; installer rollback only |
| `policy` | Read existing local policy; changes use `--allow-elevated` or `--disallow-elevated`, `--execution supervised\|unsandboxed`, `--dry-run`, `--destination DIR` |
| `init` | `--project DIR`, `--dry-run`, `--approve-checks`; resolves enclosing Git root, preserves configuration/instructions, warns if repository exceeds `10,000` files |
| `plan` | `--project DIR --tickets FILE_OR_DIR`; optional `--paths`, `--checks`, `--dry-run`, `--out FILE --approve [--overwrite]`; deterministically compiles Markdown tickets (including optional `Role` and `Model` fields) into a schema-valid v1 `tasks.json` |
| `spawn` | `--project DIR --branch fix\|feature/name`; optional `--worktree DIR`, `--base REF`, `--tasks FILE`, `--link-deps` (links top-level `node_modules` via junction/symlink; safely unlinked by `clean` if still owned), `--run`, `--trace [off\|on-failure\|always]` (with `--run`), `--dry-run`, `--approve`; creates an isolated linked Git worktree outside the main checkout |
| `worktrees` | `--project DIR`; read-only JSON listing of main and linked Git worktrees with branch, dirty state, and Anth run status (no locks acquired) |
| `clean` | `--project DIR (--worktree DIR \| --branch NAME)`; optional `--dry-run`, `--force`, `--approve`; safely unlinks an owned `node_modules` junction/symlink (leaving main dependencies and unrelated links untouched) and removes the linked worktree via `git worktree remove` while preserving Git branches; always refuses main checkout and active/unconfirmed Anth processes |
| `run` | `--project DIR --tasks FILE --approve`; optional `--branch fix/name`, `--allow-dirty`, `--execution`, `--model`, `--trace [off\|on-failure\|always]` (default `on-failure`; bare `--trace` = `always`), budgets below |
| `resume` | `--project DIR`, optionally `--clear-stale-lock`; saved approval/model/mode/budgets constrain continuation |
| `verify` | `--project DIR`, optionally `--clear-stale-lock` after reviewed cleanup; diagnostic required checks, no task acceptance |
| `status`, `report` | `--project DIR`; read-only status (optional `--format json` on `status`); `report --format json\|markdown\|csv` gives projected events/metrics; default report retains status JSON |
| `trace` | `--project DIR`; optional `--run-id UUID`, `--file NAME`, `--last`, `--format text\|json`; read-only viewer for redacted local traces under `<git-dir>/anth/traces/` (no locks) |
| `accept` | `--project DIR --approve`; explicit owner acceptance only after current verified proof |
| `archive` | `--project DIR [--dry-run] [--clear-stale-lock] --approve`; safely moves a stale or finished `run.json` to `run-<id>.json` so history is preserved and `status` resets to `no_run` (refuses active/owned processes) |
| `reflect` | `--project DIR [--limit N] [--format text\|json]`; strictly read-only trace analyzer that groups recurring failures into structural check candidates first vs. `Rule \| Enforced by` table candidates vs. one-offs, and reports post-compaction readiness |

Budgets: `--max-tasks` (3), `--max-attempts` (3 including first attempt), `--max-invocations` (9), `--attempt-timeout-ms` (300000), `--total-timeout-ms` (1800000 including downtime). Optional `--max-observed-tokens N` gates another invocation from returned valid totals; it is not a billing cap and an active call may overshoot. No run dry-run, interactive task wizard, automatic skill installer or cancel command is implemented. Use Ctrl+C for current owned work. Project commands other than init expect the actual root when invoked from elsewhere.

## From approved ticket to controller

1. Use Grill Me/spec/tickets only when the task warrants them. Keep local planning local; some external skill defaults publish issues or commit. Owner instructions override those defaults.
2. Translate **approved** behavior into a reviewed snapshot: stable ID/title, measurable acceptance, allowed paths, existing check IDs and dependencies. Use `anth plan --tickets <file-or-dir>` for structured Markdown tickets (`pocock:to-tickets` or H2 format); there is still no prose-guessing compiler for unstructured specs. Freeze meaningful tests separately before executing the implementation task; protect verification definitions.
3. Preview/init the selected Git repository, review `.anth-project.json`, then approve its command contract. Avoid initializing the Anth checkout merely to prove startup.

```bash
bun anth.mjs init --project "../example project" --dry-run
bun anth.mjs init --project "../example project"
# Review/edit the proposed commands, protected paths and signing policy first.
bun anth.mjs init --project "../example project" --approve-checks
```

The queue below assumes approved configuration has a meaningful required check with ID `test`. Replace paths/criteria with actual approved ticket facts; it is a schema example, not a ready-to-run product specification.

```json
{
  "version": 1,
  "tasks": [{
    "id": "fix-label",
    "title": "Use the agreed empty-state label",
    "acceptance": ["The empty state renders the approved label and preserves existing behavior"],
    "paths": ["src/label.mjs"],
    "checks": ["test"],
    "dependsOn": []
  }]
}
```

Keep private queues local according to the target project's policy. Anth does not edit its ignore file. Paths are exact files or directory prefixes ending in `/`; dependencies reference task IDs. Optional `allowNoChange: true` authorizes verification of existing work; it does not waive checks. The run embeds the approved queue, so later editing the input cannot expand that run.

```bash
bun anth.mjs run --project "../example project" --tasks "../example project/tasks.json" --branch fix/label --approve --max-tasks 1 --max-attempts 2 --max-invocations 2
bun anth.mjs status --project "../example project"
bun anth.mjs report --project "../example project" --format markdown
```

If the reviewed tree is dirty (including untracked queue/config), `--allow-dirty` records that exact baseline; do not discard work to avoid the guard. An existing branch must be selected manually after review; the controller creates a new related feature/fix branch only when needed. Review ordinary/staged diffs, commits, behavior and proof before any separately authorized acceptance or publication. Fresh AGY attempts get task/context/failure feedback; no supported per-task skill field pins `implement`. Exact skill propagation is still an integration-validation task, not assumed from a successful response.

## Capability inventory

Classification refers to the stated scope; a current on-device observation is not a universal product guarantee.

| Capability | Classification | Supporting source / evidence |
| --- | --- | --- |
| Safe global file install/update/remove/repair | Implemented and validated | [installer](../anth.mjs), [safety tests](../tests/safety.test.mjs): seven files, spaces, conflicts, backups, interrupted operations |
| Short CLI launchers | Implemented and validated in temporary destinations | Same safety suite exercises Windows and installed Git Bash forwarding/relocation; installed references depend on checkout |
| Current device `anth` access | Implemented and validated on current device | Seven-file manifest installed from a separate verified `Anth-stable` snapshot; `~/.anth/bin` registered on Windows User PATH and validated in fresh PowerShell and Git Bash processes outside the checkout |
| Full clean-device restoration | Blocked for current single-device validation setup | File-copy rehearsal and separate editor user data observed; another account/device remains deferred, not a runtime blocker |
| Git-root project init | Implemented and validated | [project](../lib/project.mjs), [project tests](../tests/project.test.mjs): repeat/preview/subfolder, preserves existing instructions |
| Approved queues/dependencies | Implemented and validated | [controller](../lib/run.mjs), project/audit tests: task validation and embedded immutable approval snapshot |
| Sequential delegated execution | Implemented and validated in scoped fixtures and historical AGY pilots | [progress](progress.md), project tests; new hardening has no fresh provider call |
| Bounded Ralph correction | Implemented and validated | Real failed-check feedback previously observed; callback regressions, stop/budget behavior in project tests |
| Independent deterministic verification | Implemented and validated | [verify](../lib/project.mjs), project/audit tests; human judges check adequacy |
| HEAD/index scope enforcement | Implemented and validated | [audit A](../tests/audit.test.mjs), [hardening receipt](../evaluation/hardening.json); observation boundaries, not containment |
| Persisted verification integrity | Implemented and validated | Audit B: exact check coverage/revision binding, stale acceptance, preserved bytes and explicit rechecks |
| Process cleanup/interruption recovery | Implemented and validated in stated native cases | Audit C: all check phases, live/unknown guards, cancellation; detached children/power loss excluded |
| AGY managed adapter | Implemented and historically live-validated; current hardening not provider-replayed | [agy](../lib/agy.mjs): fresh headless stream JSON/settings/timeouts; [compatibility](compatibility.md) |
| Natural-language → approved JSON → controller | Validated via manual/agent schema bridge | Conversational C1 pilot translated an interactive `pocock:to-tickets` local artifact into `tasks.json`, executed via `Anth-stable` on `gemini-4-carbon-medium`, passed frozen checks, and received owner acceptance; no automatic compiler |
| Pocock skill workflow | Partially validated | Local native spec/tickets/implement/PR draft exercise; [skills](skills.md) documents provider/companion limits |
| Replaceable skill packs and missing-skill fallback | Implemented and validated at instruction/core level | [preferences](../shared/preferences.md), [workflow](workflow.md), callback tests require no external pack; arbitrary packs not fully validated |
| Complete implementation-skill propagation | Partially implemented | Prompt asks relevant skills; per-attempt exact body/companion binding is not implemented or demonstrated |
| Native AGY swarm | Partially validated external capability | Read-only smoke reported; no Anth swarm scheduler or safe parallel-write claim |
| Parallel implementation | Optional isolated worktree lifecycle (`anth spawn`, `anth worktrees`, `anth clean`) | Each linked worktree gets its own files, branch, index, and `<worktree-git-dir>/anth/` lock/state; serial per worktree, safe branch-preserving cleanup, no auto-merge or detached daemon |
| Hooks | Implemented/observed in disposable probes; not globally installed | Optional [session-start hook](../templates/agy-hooks.example.json) and [post-compaction `PreInvocation` hook](../templates/agy-post-compact-hook.example.json) calling [agy-hook.mjs](../lib/agy-hook.mjs), plus prompt-level fallback in `shared/`; managed checks remain controller-owned |
| Copilot/Codex/Antigravity editor configuration | Implemented; activation scope varies | [compatibility](compatibility.md): identities, supported discovery, scoped startup/continuity evidence; no alternate managed adapters |
| Observability/report/metrics | Implemented and validated with callbacks/recorded data | [evaluation](evaluation.md), [evaluation tests](../tests/evaluation.test.mjs); journals non-authoritative, unknown values null |
| Reproducible evaluation | Implemented and validated for model-free scenarios | 40 repeated outcomes; historical six live rows; optional live evaluator not newly run |
| Fresh AGY receipt on hardened code | Validated in scoped C1 pilot | [C1](roadmap.md#c1-conversational-ticket-to-controller-pilot): 1 task, 1 attempt (`31,821` observed tokens, `75,736` ms, `1,901` ms harness overhead), frozen tests/canary/HEAD/index intact, owner-accepted |
| Native receiving-agent handoff | Validated in AGY takeover session | Fresh AGY session ingested this handoff chain, verified 50/13 SHA-256 baselines, configured [.anth-project.json](../.anth-project.json), separated `Anth-stable`, and completed D1/C1 |
| Remote CI/merge enforcement | Implemented workflow; validation blocked on publication authorization | [Windows workflow](../.github/workflows/test.yml) exists; remote run/branch rules unobserved |
| Linux/macOS, remote scheduling, history sync, other managed providers, OS containment | Unsupported | No claim inferred from source portability, diagrams or subscription tier |

## AGY transition checks

Version 1.6.4 was rechecked during this handoff. Its help (exit zero) declared print/output/settings/conversation/no-server flags and plugin/models/usage commands. Help writes to stderr in this build: capture both streams before interpreting absence. No account, subscription, quota or authentication capability was established by help/version. Recheck when the receiving environment changes.

```powershell
agy --version
agy --help 2>&1
agy models
agy plugin list --json
```

Keep model/provider/usage output private; report only relevant capability facts. Use the installed usage command's own help before inspecting supported quota metadata. Verify sign-in through the product's supported interface, not authentication stores. A proposed Google AI Pro subscription is not proof of entitlement/model availability and is never an Anth prerequisite. A successful help command is not a headless execution test.

Use `/skills`, provider metadata and explicit invocation to distinguish native commands from namespaced plugins. Companion file identity and actual reads are separate evidence; see [skills](skills.md) and [restore procedure](restore-skills.md). Inspect supported hook configuration structure without executing unknown hooks. Do not change publisher flags, install duplicate packs or enable hooks merely because startup did not mention a skill.

For headless integration, use the bounded existing [AGY adapter](../lib/agy.mjs) in a disposable approved project; inspect its flags against installed help. It filters conversation/tool text, records result usage/duration when available, and refuses structured denials even when AGY exits zero. It uses `--no-server`, fresh print invocations, explicit timeout and invocation-only settings. Supervised approval can be denied headlessly; the saved explicit unsandboxed/elevated policy remains standing authorization for its environment, not for new task scope or containment. Read policy with `bun anth.mjs policy`; inspect/reverse choices through [README](../README.md#remember-a-personal-execution-choice). No global permission rewrite or Windows/UAC adjustment is part of handoff.

Use native AGY swarm/goal only after actual tool/picker checks and an approved bounded workload; a read-only delegation probe does not prove parallel editing. Session recovery uses an explicitly selected supported native conversation when available. Anth's `resume` instead uses repository/state/checks, not the most recent chat. No credentials, quota bypass, raw history import or unsupported session export is needed. Official reference links are in [compatibility](compatibility.md); verify the current product rather than borrowing a similarly named editor's behavior.

## Testing and development boundaries

```bash
bun test --timeout 30000
bun evaluation/evaluate.mjs --fixtures --repeat 2
bun evaluation/evaluate.mjs --render-observed --check
```

Latest runtime suite: 81 native Windows/Bun tests, 565 assertions, zero failures; repeated evaluator 40 expected outcomes. Source/receipt hashes are in [hardening.json](../evaluation/hardening.json). Compare those hashes before reusing old results after code changes. Meaningful regression tests belong beside the existing suites. Use fresh temporary output for evaluations; existing output is refused. Live evaluation explicitly spends quota and requires its own approval flag; it was not run in hardening/handoff.

No `package.json`, dependency install or build service is required. Windows/Bun/Git are the supported baseline; Python is optional for one existing second-stack check. Remote CI remains unobserved. For documentation-only changes check relative links, JSON examples, ignore behavior and source-hash consistency instead of repeatedly spending minutes on unrelated runtime tests.

## Requirements and decisions reconciled

The original ultimate prompt was recovered from the owner's supplied text snapshot and retained as a local archival input, `docs/prompts/Anth_Ultimate_Master_Prompt.md`. The architecture/evaluation brief, target-state contract and independent audit remain alongside it. These inputs are outside the public-file whitelist; this reference and the handoff preserve the operative decisions even when the inputs are omitted from a public copy.

| Requirement/history | Actual disposition |
| --- | --- |
| Original master §§1–7: portable setup, discovery, native context, proportionate workflow | Installer/preferences/startup and workflow implemented; product identities/provider limits recorded in compatibility/skills docs. Original 14-file/four-file-install descriptions are historical, not present counts. |
| §§8–10: verification, durable state and bounded execution | Existing controller/config/queue/checks/recovery; audit A/B/C strengthen Git/proof/process correctness. Native AGY pilot evidence is historical; current runtime proof is the 81-test native suite. |
| §§11–13: review/Git flow, CLI and validation | Supported commands, per-project signing policy, scope detection, human acceptance, installer/controller suites. Remote merge gates require separate authorization and observation. |
| §§14–16: T0–T5, lift-off gates and initial approval directive | Historical milestones and F/H/D/P gates live in progress. Initial wait-for-plan instructions were superseded by subsequent owner approvals; this handoff does not authorize fresh features. |
| Architecture/Observability/Evaluation §§1–9 | Diagrams, events, metric definitions, reports, model-free reproduction, historical live comparison and approved case study implemented; missing measures stay unavailable. |
| Target-State Contract §§1–21 | Reconciled with actual equivalents (no forced `src/` or `.harness/` migration). |
| Independent audit A/B/C | Focused fixes and native regression/evaluation receipts complete; recorded in [hardening.json](../evaluation/hardening.json). |

**Settled design decisions:** Bun/JavaScript and minimal dependencies fit native Windows and readable tooling; local-first shared orchestration avoids extra infrastructure/engine copies; private durable state survives fresh agent contexts without transcript import. A callback boundary keeps the controller independent of AGY reasoning, while only AGY has a live managed adapter. Native skills/hooks/read delegation are reused where verified. Checks run outside the model conversation; technical verification and human acceptance remain distinct. Preferences/stage mappings stay in ordinary instructions so packs can be replaced without core changes. Small tasks do not require specs/queues. Saved execution/elevation opt-in governs the environment; explicit approval governs task scope and budgets. No Docker/WSL/VM/cloud/paid subscription is required.

**Superseded or qualified statements:** the original prohibition on elevated execution was overridden by the owner's persistent local opt-in; no OS/UAC repair is required. Old non-Git init wording is corrected: init now requires a worktree. Five installed device files and seven source-managed files are separate facts. Native swarm read delegation is not parallel implementation. Historical accepted runs without index capture are not current hardened proof. The earlier omission of project handoff templates did not prohibit this explicitly requested repository development handoff; installers still create no project handoffs. `anth.local.example.json` remains notes, not an executable workflow-profile engine. Avoid turning any of these into a new feature requirement.
