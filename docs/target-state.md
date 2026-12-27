# Target-state reconciliation

The two owner-selected briefs are `Anth_Architecture_Observability_and_Evaluation.md` and `Anth_Target_State_Contract.md`, retained in the owner's local prompt directory. This public reconciliation maps their requirements without bundling those inputs. It is not a replacement specification. The earlier core is provisionally complete in its tested Windows scope; unresolved integration and portability checks remain limitations.

## Section-by-section disposition

| Contract section | Actual disposition and evidence |
| --- | --- |
| 1–2 Purpose and identity | Implemented: personal development configuration plus a bounded reliability harness. External agents still reason, write and invoke tools. Agent-independent intent does not mean multiple execution adapters are validated. |
| 3 Daily experience | Implemented in tested profiles: install personal rules/startup skill, initialize only when a managed batch is useful, ordinary chat for small tasks. New-device restoration remains unverified. |
| 4 Ownership | Implemented: one shared controller; project-owned source/checks/tasks; native agent implementation. [Architecture](architecture.md) maps ownership. |
| 5 Global structure | Existing equivalent retained: `lib/`, `shared/`, `templates/`, `tests/`, `evaluation/`, `docs/`. No dependency package/lockfile needed. No empty directory tree or engine rewrite. License selection remains an owner publication decision; no license permission is invented. |
| 6 Project structure | Existing equivalent retained: `.anth-project.json`, explicit task JSON, private worktree Git run state and derived reports. No `.harness/` or duplicate state. Existing project instructions and ignore files preserved. |
| 7 Installation | Implemented and temporary-destination tested: hashes, conflicts, backups, repair, update, uninstall, Windows/Git Bash launchers. PATH registration is manual; installer never changes shell profiles or system settings. Checkout must remain accessible. |
| 8 CLI | Install/update/uninstall/doctor/help/version/init/run/resume/verify/status/report implemented. Also repair, policy and accept for existing safety needs. Report supports JSON/Markdown/CSV; default status JSON preserved. |
| 9 Ordinary workflow | Personal rule and explicit `/anth` skill readiness observed in supported products; not every startup or profile is automatically instrumented. No mandatory controller/spec/queue for a small edit. |
| 10 Delegation | Serial approved tasks, dependency selection, independent checks, bounded correction and stop/review validated in fixtures and scoped native batches. No background scheduler or guaranteed unattended response to unexpected product prompts. |
| 11 Lifecycle | Actual state names use `verified` and `needs_review`; human acceptance separate. Atomic authoritative state saves, run locks, checkpoints and interrupted checks covered by tests. |
| 12 Ralph loop | Implemented: fresh invocation with task/context/failure feedback, saved limits, source inspection and independent checks. No infinite retries. Optional token threshold observes returned totals; not a billing cap. |
| 13 Interoperability | AGY CLI initial live execution adapter. Copilot/Antigravity editor readiness and continuity observed; Codex uses supported instructions/skill locations. No Codex/Copilot managed adapter claim. |
| 14 Skills and workflow | Instruction-based stage mapping, catalog checks, missing-skill fallbacks and pinned restoration references implemented. Pack-independent controller tested with callbacks requiring no skills. Automatic third-party download/dependency resolution and executable profile registry are not implemented. |
| 15 Environment | Windows/Bun/Git and authorized elevated unsandboxed mode supported, safer default retained. No Docker/WSL/admin installation requirement. No OS isolation claim. |
| 16 Terminal/reporting | Actual structured status and derived evidence reports implemented. Illustrative animation/progress text is not copied as fabricated execution. Human interventions unavailable unless explicitly measured. |
| 17 Failure behavior | Existing tests cover verification failure, false done, interruption, malformed state, stale/concurrent locks, unexpected Git edits, quota classification, missing checks, installer interruption/repair and cancellation. Journal corruption is non-authoritative and reported. Real provider outages and every filesystem failure are not exhaustively reproduced. |
| 18 Boundaries | Preserved: no dashboard, DB, cloud orchestration, custom swarm, automatic deploy/merge or telemetry service. Local metadata journals are not external analytics. |
| 19 Definition of done | Local core and observability have passing automated evidence and scoped native observations. Full second-device/account restoration, remote CI, automatic skill integration and parallel implementation are not passed gates. |
| 20 Final report | [Progress](progress.md), [evaluation](evaluation.md) and this table separate measured, unavailable and deferred capabilities; no blanket all-environment completion claim. |
| 21 Discipline | Working mechanisms reused; no state migration, new dependencies, source publication or real agent-settings update in this phase. Architecture and benchmark descriptions refreshed after reconciliation. |

## Project layout equivalence

| Proposed `.harness/` artifact | Existing supported equivalent |
| --- | --- |
| `config.json` | Project `.anth-project.json` |
| `tasks.json` | Explicit approved `--tasks` file, also embedded in durable run state |
| `state.json` | `<worktree-git-dir>/anth/run.json` |
| `progress.md` | `report --format markdown` output generated on request |
| `runs/` | Archived runs and `events/` in that private worktree directory |

The contract expressly says to reuse equivalents and avoid competing truth. Keeping Git-local state also avoids accidentally publishing private diagnostics. It is intentionally absent from clones. Share reviewed project config/queues if useful; keep machine paths and local evidence private. Anth does not silently edit a project's ignore file. A project-local handoff remains optional manual documentation, not required by the execution engine.

Initialization now requires a Git worktree and resolves its root. Older configuration files created outside Git or below a worktree root are not moved, deleted or adopted automatically. Review such a configuration before deliberately integrating it at the repository root; this change does not rewrite saved execution state. Other project commands still expect the explicit root when called from elsewhere.

## Short command and updates

Installation now owns two launcher files under the destination's `.anth/bin/`, in addition to the five agent files. Add that directory to the current user's PATH manually if you want `anth --help` from any project; no administrator privileges are needed. Reopen terminals after changing persistent PATH. Without registration, use `bun /path/to/Anth/anth.mjs` with a quoted real checkout path. Update from a relocated checkout refreshes launcher paths through the same conflict/backups mechanism. Uninstall removes unchanged owned launcher files but leaves the manually configured PATH entry for the owner to remove.

Only Windows PowerShell/CMD and installed Git Bash launcher execution are locally exercised. Unix syntax alone does not establish Linux/macOS install support or executable-mode handling.

## Remaining limits

| Classification | Capability |
| --- | --- |
| Implemented and locally validated | Safe installation/update/removal, repeated initialization, serial controller, checks/correction, locks, state recovery, saved personal policy, metadata report/metrics, model-free evaluation |
| Implemented, not live-validated in this phase | New opt-in four-call live evaluator; new journal/report behavior with real provider calls (callback tests pass) |
| Partially implemented | Instruction-based skill restoration and workflow selection; not an automatic downloader/profile runtime |
| Owner-deferred and unverified | Full separate-account/second-device restoration; remote Windows CI and enforced merge gates before publication authorization |
| Unsupported | Anth parallel writers, remote scheduling, raw-history synchronization, additional managed provider adapters, OS sandbox containment |
| Historical evidence only | Three direct/Anth comparison pairs; no statistically meaningful performance or cost claim |

The subsequent [focused release-hardening review](release-hardening.md) addresses unauthorized Git revision/index drift, missing persisted check evidence and verifier ownership after controller termination. New recovery receipts and validation extend existing modules/private state, without changing commands, policies or project structure. Legacy proof without an index baseline is stale rather than silently upgraded.

These are explicit dispositions, not hidden omissions or newly required work for every task. No further infrastructure is justified by current evidence. Choosing a public license and authorizing publication remain owner decisions; nothing is staged, committed or pushed by this reconciliation.
