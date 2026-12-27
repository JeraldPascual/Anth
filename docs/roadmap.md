# Continuation queue

Use [HANDOFF.md](HANDOFF.md) for current state and [development.md](development.md) for capability evidence. This is a small continuation queue, not authorization for new implementation. T0–T5 and the architecture/evaluation phase are historical completed or scoped milestones in [progress](progress.md); do not replay their initial setup instructions.

## Required reliability fixes

**None known from the three independent findings after native validation.** Audit A/B/C are implemented and regression-tested: 81 tests/565 assertions, including 19 focused audit cases; repeated model-free evaluation 40/40 expected outcomes. See [hardening.json](../evaluation/hardening.json) and [audit.test.mjs](../tests/audit.test.mjs) for remaining observation/cleanup limits. Reopen a fix only with a new reproduction or failing evidence.

## C1: Conversational ticket-to-controller pilot

**Category:** integration validation. **Status:** completed and owner-accepted on 2026-12-27 (private sanitized receipt in `.local/`).

- Outcome: an interactive AGY session explicitly read `pocock:to-tickets`, generated one local-only ticket (`.scratch/.../01-normalize-punctuation-slugs.md`, zero external tracker writes), translated it into a reviewed v1 `tasks.json`, confirmed pre-run `anth verify` failed on the frozen acceptance tests, and executed the queue via the global `Anth-stable` launcher (`gemini-4-carbon-medium`, `--max-tasks 1 --max-attempts 2 --max-invocations 2 --attempt-timeout-ms 180000 --total-timeout-ms 600000 --max-observed-tokens 150000`).
- Evidence: 1 attempt, 1 invocation, 0 corrections, `31,821` observed total tokens, `75,736` ms elapsed (`1,901` ms harness overhead), complete 12-event journal including `run_accepted`, only the allowed module changed, frozen tests/canary/contract/HEAD/index verified SHA-256 unchanged, and explicit `anth accept --approve` recorded.
- Skill-propagation boundary: interactive `pocock:to-tickets` reading was directly observed; headless implementation-skill/companion reads remain unconfirmed because `lib/agy.mjs` intentionally discards streamed text and non-denial tool events.

## D1: Current-device launcher accessibility

**Category:** developer experience/setup. **Status:** completed and verified on 2026-12-27.

- Outcome: created a verified sibling `Anth-stable` snapshot outside the development repository (all 50 public and 13 hardening SHA-256 hashes verified, `observed-artifacts` and 81-test native suite passed before repointing), ran `update` with automatic backups to repoint all seven managed files to `Anth-stable`, added `~/.anth/bin` to Windows User PATH (leaving System PATH unchanged), and verified `anth --version`, `anth --help`, `anth doctor`, and `anth update --dry-run` from `%TEMP%` in fresh PowerShell and Git Bash processes.

## P1: Public alpha preparation

**Category:** publication decisions/documentation. **Priority:** only when publication is requested. **Status:** waiting for owner decisions; not a core runtime blocker.

- Objective: review the exact public-file set, choose a license, and prepare a focused signed commit/PR according to the owner's policy.
- Files: [README](../README.md), [.gitignore](../.gitignore), [progress](progress.md), prompt inputs, future owner-selected license, [CI workflow](../.github/workflows/test.yml).
- Dependencies: explicit commit/publication authorization, Git author identity (`user.name` / `user.email`), and signing classification (`signingRequired: true` in [.anth-project.json](../.anth-project.json)); all files are currently untracked, so `git diff` alone is insufficient. Prompt inputs (`docs/prompts/`) and `.local/` are excluded by [.gitignore](../.gitignore); review actual staging before committing.
- Acceptance: no private inputs/paths/secrets, source/evidence links intact, current native checks recorded, public capability claims match evidence. No architecture reorganization unless a specific problem demands it.
- Verification: explicit file inventory, secret-pattern/manual review, staged diff when authorized, relevant tests. After authorized publication, observe Windows CI and separately configure/test merge rules if requested; workflow existence is not enforcement.

## I1: Profile and portability validation

**Category:** integration validation. **Priority:** optional when another environment is available. **Status:** full device/account proof blocked by the current one-device setup, not by Anth execution.

- Objective: validate restore, product discovery and policy/signing setup on a fresh supported account/device without credential synchronization.
- Files: [restore guide](restore-skills.md), [compatibility](compatibility.md), [installer](../anth.mjs), [skill sources](skills.md).
- Dependencies: owner-provided environment and separately configured product authentication/signing; do not require OS replacement, paid services, Docker or WSL.
- Acceptance: safe install/repeat/update/remove; correct personal/project readiness and active skill providers; missing capabilities reported honestly. Existing editor-user-data/file-copy tests do not substitute for this proof.
- Verification: temporary destination first, then only authorized personal integration and supported read-only startup/continuity checks. Preserve private diagnostics locally.

## Optional future enhancements

Parallel implementation, alternate managed adapters, broader platforms and remote operation are unsupported today and have no approved implementation ticket. Consider one only when actual workload evidence justifies it. A proposal must identify relevant controller/adapter/process/state files, required isolation/ownership, independent acceptance checks, integration-conflict tests and usage limits before code changes. Native AGY read delegation remains available when verified; it does not justify a custom swarm framework.

No queued dashboard, database, transcript synchronizer, automatic skill downloader, deployment service or new execution engine is needed to finish this handoff.
