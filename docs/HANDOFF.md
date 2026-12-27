# Anth development handoff

**Milestone:** Windows-first local harness MVP plus focused release hardening. This is the entry point for a fresh AGY session, independent of the previous Codex conversation. Source and reproducible evidence outrank status prose. The original core phase is provisionally complete; current work is continuity, not a redesign.

## Start here

1. Read [root instructions](../AGENTS.md), then this document.
2. Inspect `git status --short --branch --untracked-files=all`, `git diff --cached --name-only`, and whether HEAD exists. Preserve the current tree.
3. Read the relevant [development reference](development.md) and [architecture](architecture.md); verify source hashes against [hardening evidence](../evaluation/hardening.json) before treating old test results as current.
4. Reproduce relevant checks. For a plain startup request, report readiness; continue only already approved work. Select a new task through the [continuation queue](roadmap.md), rather than replaying historical master prompts.

## What Anth is

Anth carries personal instructions, workflow and skill restoration references across projects, and supplies a small controller for explicitly approved AGY batches. AGY reasons and edits; Anth persists tasks, checks results independently, feeds failures back within fixed limits, and stops for review. Small changes remain ordinary chat. No subscription, external pack, Docker, WSL, VM or cloud service is mandatory.

The current implementation uses plain JavaScript/Bun without package dependencies. Global install copies seven owned files: five supported agent instruction/startup files plus Windows/Git Bash launchers. Projects receive minimal configuration, not another copy of the engine. **Current device observation:** AGY 1.6.4; the seven-file personal manifest is installed and repointed to a separate verified sibling `Anth-stable` snapshot, and `~/.anth/bin` is registered on Windows User PATH (`anth` resolves globally in fresh PowerShell and Git Bash shells outside the repository). [Installation](../README.md#get-started) and [capability inventory](development.md#capability-inventory) distinguish source support from installed availability.

## Current Git and change boundary

At the initial Codex-to-AGY handoff: branch `feature/anth-harness`, **no HEAD commit**, no tracked/staged files, no remote, and all project source/documentation untracked. Anth's own [.anth-project.json](../.anth-project.json) is now configured, approved, and verified (`test` and `observed-artifacts`, `signingRequired: true`). `.local/` contains private validation workspaces/receipts, including linked real-project worktrees and the C1 pilot fixture; it is not disposable scratch to delete wholesale.

An initial review ZIP predates these hardening changes. Its audit is an input, not a current source snapshot. The incoming agent inherits the present tree as existing work; record later edits separately. The dated [file inventory](../evaluation/handoff.json) records the 50 pre-AGY incoming public filenames/hashes; [hardening source hashes](../evaluation/hardening.json) provide the tested runtime baseline. The inventory is not live task state. Local archival prompt inputs under `docs/prompts/` remain outside the public-file whitelist and are excluded by [.gitignore](../.gitignore).

## Components and state

| Location | Responsibility |
| --- | --- |
| [anth.mjs](../anth.mjs) | CLI routing, safe owned-file install/update/uninstall/repair, diagnostic help/version |
| [lib/project.mjs](../lib/project.mjs) | Git-root initialization, check contracts, file/HEAD/index fingerprints, deterministic verification, evidence validation and verifier process receipt |
| [lib/run.mjs](../lib/run.mjs) | Approved queue, serial dependency order, bounded correction, canonical run state, resume/status/acceptance |
| [lib/agy.mjs](../lib/agy.mjs), [process.mjs](../lib/process.mjs) | Headless adapter, filtered result/denial metadata, bounded subprocesses/cancellation |
| [lib/local.mjs](../lib/local.mjs), [policy.mjs](../lib/policy.mjs) | Atomic files/locks/process identity and saved personal execution policy |
| [events.mjs](../lib/events.mjs), [report.mjs](../lib/report.mjs), [metrics.mjs](../lib/metrics.mjs) | Non-authoritative local event journal, derived exports and pure measurements |
| [shared/](../shared/), [templates/](../templates/) | Preferences/startup skill and optional project examples; external packs are not bundled |
| [tests/](../tests/), [evaluation/](../evaluation/) | Disposable safety/regression tests, model-free evaluator and sanitized historical evidence |

Project `.anth-project.json` owns reviewed checks; the approved queue is embedded in private `<worktree-git-dir>/anth/run.json`. That run is task authority. Previous/archived runs support recovery; `verification-process.json` tracks current check ownership, including standalone verification. Event JSONL and reports never override canonical proof. No duplicate `.harness/` directory or engine is required. Read [execution/recovery](execution.md) before handling interrupted or stale records.

## Operating Anth

From the checkout, `bun anth.mjs --help` lists entry points. Implemented commands are `doctor`, `install`, `update`, `uninstall`, `repair`, `policy`, `init`, `run`, `resume`, `verify`, `status`, `report`, `accept`, `--help`, and `--version`. [Development command reference](development.md#command-reference) covers actual arguments; optional `anth` is a launcher, not another runtime.

Preview installation with `bun anth.mjs install --dry-run` (or `update --dry-run` for an existing installation). Apply only within authorized setup. For a managed project, preview/init its Git root, review/approve real commands, translate approved tickets into the supported JSON queue, then invoke `run --approve` with scope/branch/budgets. [The walkthrough](development.md#from-approved-ticket-to-controller) gives the actual schema and commands. Do not initialize Anth itself merely for this handoff.

The loop is: preflight → eligible task → fresh bounded AGY attempt → scope/HEAD/index checks → independent selected and earlier regression checks → bounded correction or verified task → final union → `needs_review`. Human acceptance is separate. Saved time/attempt/invocation/token thresholds survive resume. No raw conversation is needed. No implicit permission to commit/push/merge/deploy follows from passing checks.

## Reliability and latest evidence

The three independent findings are resolved in the tested local scope: **A** rejects unauthorized commits/index drift and preserves staged work; **B** rejects incomplete or mismatched persisted proof and preserves invalid bytes before explicit re-verification; **C** persists verifier ownership and reports interrupted controllers, refusing live/unknown processes before stale-lock reclamation. See [hardening.json](../evaluation/hardening.json) and [audit.test.mjs](../tests/audit.test.mjs).

Latest native Windows/Bun suite: **81 tests, 565 assertions, zero failures**, including 19 audit regressions. Repeated model-free evaluation: **40/40 expected outcomes**, including 16 deliberately failed/blocked outcomes. Historical generated artifacts match their six-row source. [Evidence JSON](../evaluation/hardening.json) contains commands, receipt hashes and tested-source hashes; [methodology](evaluation.md) separates fixture tests from provider results. There were no fresh AGY model calls during hardening.

```bash
bun test --timeout 30000
bun evaluation/evaluate.mjs --fixtures --repeat 2
bun evaluation/evaluate.mjs --render-observed --check
```

Tests use temporary repositories/homes and controlled callbacks/processes, not real agent settings. A fake-agent pass is not live AGY proof. In the initial native hard-kill probe Bun's verifier exited with its controller; refusal of a surviving live/uncertain process is separately fault-tested. Spawn-to-record windows, arbitrary detached children and power-loss durability remain outside the guarantee. Legacy runs without an index baseline are readable but stale; approve a new baseline rather than silently upgrading history.

## Skills, environment and unresolved work

The preferred substantial-work sequence remains Grill Me → To Spec → To Tickets → Implement → Review, with [proportionate workflow](workflow.md), optional packs and plain-document fallbacks. [Skill/provider records](skills.md) distinguish pinned file identity, explicit invocation and observed companion loading. In the [C1 conversational pilot](roadmap.md#c1-conversational-ticket-to-controller-pilot), an interactive AGY session explicitly read `pocock:to-tickets`, generated a local-only ticket, translated it into a v1 queue, and executed it through the global `Anth-stable` controller (`gemini-4-carbon-medium`, 1 attempt, 0 corrections, frozen tests/canary/HEAD/index preserved, owner-accepted). Headless implementation-skill propagation remains unconfirmed by design because [lib/agy.mjs](../lib/agy.mjs) discards streamed text/tool traces and `promptFor()` requests relevant skills without pinning a pack or injecting skill bodies.

The adapter uses fresh AGY headless stream JSON, session-only settings and timeouts; it discards response/tool text and catches denial events. Native history resume/export and cross-provider transcript transfer are not dependencies. Recheck installed help, providers, quota/authentication and permission behavior through [AGY transition checks](development.md#agy-transition-checks). A possible Google AI Pro subscription does not establish any capability. Preserve the saved elevated/unsandboxed opt-in without repeated elevation questions; it is not containment.

No known required A/B/C fix remains after the recorded suite. Remaining work is integration evidence and publication choices: actual user launchers/PATH, the conversational controller bridge, clean-device restoration, remote CI and license/public-file decisions. Parallel implementation, alternate managed adapters and remote scheduling are unsupported, not release prerequisites. Three live comparison pairs passed both arms, with direct AGY faster in all three; no general performance benefit is established.

**Next tasks:** [C1](roadmap.md#c1-conversational-ticket-to-controller-pilot) and [D1](roadmap.md#d1-current-device-launcher-accessibility) are complete and verified. Remaining items in the [continuation queue](roadmap.md) are [P1](roadmap.md#p1-public-alpha-preparation) (signed baseline commit, public license choice, and remote CI when publication is authorized) and optional [I1](roadmap.md#i1-profile-and-portability-validation) when a second account/device is available.
