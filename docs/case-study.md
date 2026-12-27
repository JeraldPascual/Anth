# Approved existing-project case study

The owner approved a lint-tooling task in LaunchPadPH, an existing Next.js/TypeScript project. This is a sanitized account of the existing approved experiment, not permission to change that project again. Private source, full paths, command output and conversation contents are withheld.

| Stage | Observed evidence |
| --- | --- |
| Starting state | Separate `fix/noninteractive-lint` worktree at base commit `5a06e0745cb13e2fb41b1b4745fc7aa00959681e`; original checkout and unrelated edits preserved |
| Baseline | Unit/type checks passed; recommended lint rules found 39 errors and 56 warnings across 151 application files |
| Approved scope | Make lint noninteractive, preserve findings and meaningful exit codes; no broad application cleanup, new dependency or production access |
| Execution | One AGY invocation, 102,163 ms; one task, maximum two attempts/two calls; four-minute attempt and 15-minute overall limits |
| Independent verification | Required lint-behavior, unit and type checks passed; final union reran checks |
| Retained failure | Optional lint-cleanliness check exited 1 with the unchanged baseline findings; visible, not hidden or converted into a pass |
| Additional probes | Clean fixture exit 0 and operational-failure exit 2 observed |
| Final source diff | Three files: package lint command, small lint script and testing guide; application source, dependencies, lockfile and CI unchanged |
| Human review | Owner accepted the tooling task; current technical status remained needs_review, with acceptance recorded separately |
| Remaining limits | Lint debt remains; build/browser checks were not run for this tooling-only task; no commit or publication |

No correction invocation was needed in this task. A complete intervention count and phase-by-phase timestamp series were not instrumented at that time, so they are unavailable rather than zero. The recorded invocation duration is not a full execution timeline or a causal overhead measurement. Existing worktree evidence remains private and can be inspected locally through read-only Anth status/report.

## Unsuccessful review evidence

A later date-formatting task initially passed targeted checks but reviewer inspection found a valid-year regression and a lowercase-timestamp bypass. Two added frozen regressions drove a bounded follow-up. That follow-up fixed the source, but a reviewer-authored historical timezone expectation was wrong, so the controller stopped on a failed check. Comparing original behavior established the expectation error; the reviewer corrected the test.

A new approved verification-only run subsequently passed all eight date tests, all 29 unit tests and type checking without changing source. The earlier failure remained archived unchanged. Current evidence was refreshed; human acceptance stayed pending. This demonstrates detection, review and recovery, not autonomous perfection or proof that configured tests cannot miss bugs.

These facts and their original chronology are retained in [progress](progress.md#first-existing-project-task). The fresh event format introduced later does not fabricate retrospective events for these runs.
