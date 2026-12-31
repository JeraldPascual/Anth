# Managed project work

Ordinary chat remains the fast path. This optional controller gives approved work persistent progress, independent checks, and bounded correction. Bun, Git, reviewed commands, and AGY CLI are required. Elevated execution requires a persistent personal opt-in; a non-elevated session is not mandatory once explicitly authorized. No second provider or paid tier is required by Anth.

## Ownership

Anth holds one controller implementation. Each project owns architecture, source, tests, requirements, and `.anth-project.json`. Private `<worktree-git-dir>/anth/run.json` is the authoritative execution record; reports derive from it. The submitted queue is copied into it at approval. Editing the input queue cannot silently expand an existing run.

The user's `~/.anth/manifest.json` describes installed files only. No runner code is copied into projects. No raw model response or conversation history is persisted by Anth; AGY can retain its own session according to its policy.

## Initialize and approve checks

```bash
bun anth.mjs init --project "../my project" --dry-run
bun anth.mjs init --project "../my project"
```

Initialization requires Git and resolves the enclosing worktree root. It preserves custom files, instructions, dirty work, and existing configuration. It proposes `bun run` for existing package scripts named test/lint/typecheck/build, or Bun tests for top-level JavaScript test files. It executes none. Other stacks use explicit command arrays.

Review the generated configuration; retain its generated project ID. An example for an existing JavaScript suite:

```json
{
  "version": 1,
  "projectId": "keep-the-generated-project-id",
  "checksApproved": false,
  "signingRequired": false,
  "protectedPaths": [".anth-project.json", "package.json", "tests/behavior.test.mjs"],
  "checks": [
    { "id": "test", "command": "bun", "args": ["test"], "cwd": ".", "timeoutMs": 120000, "required": true }
  ]
}
```

`signingRequired: null` means unresolved; set it from owner/project policy. The controller does not create commits; an unsandboxed agent is not prevented from doing so, and observed unauthorized HEAD/index drift blocks completion. Mark verification definitions/fixtures as protected. Existing test-directory and `.test.`/`.spec.` files are also protected during managed attempts. Changing existing tests requires separate review and a new approved contract; the current runner refuses those implementation edits.

```bash
bun anth.mjs init --project "../my project" --approve-checks
bun anth.mjs verify --project "../my project"
```

Approval allows those commands to execute project code with your account's permissions. Anth uses argument arrays without shell interpolation; package scripts can still invoke shells and access the host. Commands require an existing project-relative working directory and positive timeout. Missing/unapproved checks, unknown IDs, empty selections, timeout/cancellation, unexecuted required checks, and source mutations during checks cannot pass. Optional failed checks remain visible. Protect every definition the checks depend on; Anth cannot prove test adequacy.

Git-tracked files named exactly `.env.example` may be fingerprinted without printing their contents; they are automatically protected from managed task edits. Task paths still reject them. Untracked examples and real environment-file names remain refused when Git-visible; ignored local secrets are not imported into task state. This narrow compatibility exception is not a secret scanner or permission to read credentials.

## Approve a queue

Use existing approved tickets/specs, translated into a small execution snapshot when needed. You can compile local Markdown tickets deterministically with `anth plan`:

```bash
bun anth.mjs plan --project "../my project" --tickets "../my project/.scratch/feature/issues" --dry-run
bun anth.mjs plan --project "../my project" --tickets "../my project/.scratch/feature/issues" --out "../my project/tasks.json" --approve
```

`plan` reads a directory of `*.md` tickets (or a single Markdown file) and parses headings, acceptance checklists (`- [ ] ...` or `## Acceptance criteria`), `**Paths:**` / `## Paths`, optional `**Checks:**` (defaults to all required checks in `.anth-project.json`), and `**Blocked by:**` references. It validates every path with `safeRelative()`, rejects overlaps with `.anth-project.json`, `protectedPaths`, or existing test/canary files, resolves dependency order with the same `validateTasks()` contract as `run`, prints the preview to stdout by default, and requires `--approve` (plus `--overwrite` to replace an existing file) before writing `--out`.

Keep private task details local. Tracking the input file is project policy; Anth never changes ignore rules.

```json
{
  "version": 1,
  "tasks": [
    {
      "id": "popup",
      "title": "Dismiss the popup when Escape is pressed",
      "acceptance": ["Escape dismisses the popup without submitting the form"],
      "paths": ["src/popup.ts"],
      "checks": ["test"],
      "dependsOn": []
    }
  ]
}
```

Paths are exact files or directory prefixes ending in `/`. Unsafe/sensitive paths, dependency cycles, and unknown checks/dependencies are refused. Acceptance text appears in the implementer prompt and report. Passing tests do not establish that every prose criterion or visual preference was tested; assess the mapping between requirements and actual checks.

```bash
bun anth.mjs run --project "../my project" --tasks "../my project/tasks.json" --branch fix/popup --approve
```

Review inputs before `--approve`: it records the task snapshot, check contract, branch, mode, and limits. There is no run preview yet; installer/init previews remain read-only. Multi-task batches need an explicitly approved related-work branch. The runner creates a new feature/fix branch if needed, never resets or force-switches an existing branch. Switch to an existing branch manually after reviewing the tree.

Dirty trees stop by default, including untracked config/queue files. Deliberately track/exclude them, or review all changes and use `--allow-dirty`. This records a baseline, never stashes/discards/commits. Scope checks cover Git-visible files; ignored/outside-project side effects are not contained or fully detected.

## Modes and limits

| Mode | Invocation | Boundary |
| --- | --- | --- |
| `supervised` (default) | Session-only accept-edits, request-review, empty permission lists, no server reuse | Headless actions requiring unavailable approval can be denied. Use native interactive AGY when approvals are needed. |
| `--execution unsandboxed` | Explicit session-only always-proceed for trusted approved work | Broad host access, no OS containment; basic live source editing validated in disposable projects. |

Supported print/stream-JSON/settings/timeout flags are used, with an external timeout. Anth never invokes the unrestricted flag, alters global AGY permission settings, or enables Auto. Elevated execution is blocked unless `~/.anth/execution.json` explicitly permits it. Both current modes explicitly disable the unavailable terminal sandbox. [Official headless documentation](https://antigravity.google/docs/cli/headless/) explains that denied actions can still exit zero. Anth filters current-invocation events in memory, discarding streamed text, tool arguments and tool outputs. It retains terminal result metadata and structured denial flags; a native hook denial blocks the attempt even when final status says SUCCESS. Malformed, oversized, missing or ambiguous terminal evidence cannot pass. No stream or transcript archive is created.

Configure the [personal execution policy](../README.md#remember-a-personal-execution-choice) once. A saved unsandboxed default removes the need to repeat `--execution unsandboxed`; a run can explicitly choose supervised mode. The controller records detected elevation and policy approval time. The adapter rechecks current permission before each agent invocation, including resume; revoking elevated permission blocks the next elevated invocation. Resuming retains the original approved run mode, not a newly expanded scope. No OS privilege changes or repeated elevation questions occur.

| Hard budget flag | Default |
| --- | --- |
| `--max-tasks` | 3 |
| `--max-attempts` | 3 total attempts per task, including first attempt |
| `--attempt-timeout-ms` | 300000 (5 minutes) |
| `--total-timeout-ms` | 1800000 (30 minutes, including downtime before resume) |
| `--max-invocations` | 9 |

Numeric usage fields are summed across observed responses; reports show whether every invocation supplied usage. Field meanings and overlapping totals depend on AGY's schema, so this is no billing estimate. Start with one low-risk task. Quota/auth/permission failures stop without bypass or retry storms.

Optionally approve `--max-observed-tokens 100000` on `run`. Before another agent invocation, Anth checks accumulated nonnegative integer `total_tokens`; reaching the threshold stops further calls. Missing or invalid totals also block another call when this flag is set. Input/output/cache fields are not added to that total. The saved threshold and observations survive resume; a different resume flag cannot loosen it.

This is a between-invocation threshold, not a provider-side hard token or currency cap. An already-running invocation can exceed it; checks can still verify the completed work without starting another model call. No flag means no token threshold, while the task/time/attempt/invocation limits above still apply. Reports expose observed totals and whether every invocation supplied valid totals. Runtime metadata does not establish billing cost.

For reproducible model selection, use `--model <installed-model-id>` on `run`; `agy models` lists the installed runtime's available IDs. Anth records the selection and retains it on resume, even if a different flag is supplied then. Changing the approved model requires a new reviewed run. Without this flag, AGY selects its own default; Anth reports an unpinned model as null and does not promise the resolved default stays unchanged.

Tasks move through running, verifying, verified or correcting/failed/blocked. Done text is insufficient. No change is rejected unless the approved task explicitly sets `allowNoChange: true`. Each task runs its selected checks plus those of already verified tasks. An earlier regression feeds back to the current task within its approved paths and budget. Failed dependencies block dependents; independent tasks may continue after check failure. Systemic agent failures, safety blockers, cancellation, and budgets stop execution. A final union of selected checks runs before completion; a failure there blocks review readiness.

This is Anth's bounded Ralph-style loop: fresh AGY attempt, independent verification, failure feedback, then another attempt only within the approved budgets. No separate Ralph plugin, infinite retry loop, or background engine is installed. Persistent state and real files carry context between attempts.

## Inspect and accept

```bash
bun anth.mjs status --project "../my project"
bun anth.mjs report --project "../my project"
git -C "../my project" diff
bun anth.mjs accept --project "../my project" --approve
```

Reports include task criteria, branch, changed files, actual check outcomes, attempts, limits, blockers, and acceptance. Fingerprints bind evidence to current source/branch and contract; changed evidence becomes stale. `verify` stores a diagnostic result without rewriting task completion. `accept` records human acceptance separately and does not merge, commit, publish, or deploy.

Fingerprints include HEAD and a digest of Git index entries (paths, blob IDs, modes, stages and reported index flags), alongside file bytes and branch. The approved baseline preserves existing staged work. Agent/check-side commits, staging or index-only drift block successful completion; nothing is reset or unstaged automatically. Changes between observations and remote Git effects are not contained. After a separately authorized manual commit, old evidence is stale: review both staged and committed changes, then approve a new verification-only queue using `allowNoChange: true` if appropriate. Run approval never grants an agent permission to commit.

Persisted task/final evidence must cover exactly the selected checks, without duplicate/unknown IDs, with required passed statuses and zero exit codes, matching contract and applicable source revision. Optional failed checks stay visible. Missing or inconsistent evidence is stale and cannot be accepted. If the Git baseline and source still match, explicit `resume` preserves the invalid JSON bytes in `run-evidence-invalid-<id>.json`, reruns deterministic checks, and clears prior human acceptance; it does not fabricate results or require another model call. Invalid JSON still requires manual recovery. Legacy records missing an index baseline require a new approved run rather than automatic rebasing of their proof.

For a metadata-only timeline and metrics, add `report --format json`, `--format markdown` or `--format csv`. The default unformatted report remains status JSON. New runs append local events under the private worktree Git directory's `anth/events/` and bounded, secret-redacted attempt traces under `anth/traces/<run-id>/` according to the approved `--trace` mode (`on-failure` by default, bare `--trace` or `--trace always` for every attempt, `--trace off` to disable). Existing run state remains authoritative. Missing, partial or broken journals or trace archives are reported without throwing, never filled with invented entries. `report --format json|markdown` includes only lightweight trace summary metadata (counts, triggers, tool-call counts, hashes, and relative paths) and never embeds raw trace previews, check output, or absolute paths. Reports do not run checks or modify records. Human interventions and semantic completion claims are unavailable unless separately observed. See [reporting and measurement](evaluation.md) before sharing exports; private run state and local trace files themselves are not sanitized export formats.

For a material feature, have a fresh AGY context review original requirements, actual diff, relevant files, and check evidence. A second provider is optional. For UI, run the app, inspect behavior/responsiveness, and capture screenshots when useful. Owner judgment remains required. Request bounded follow-up work on the same branch through a new reviewed queue; prior runs are archived. Include the relevant earlier regression checks in that queue's selected checks; checks from archived runs are not automatically inherited. Earlier acceptance cannot certify new changes.

## Recovery

Ctrl+C cancels and terminates only the owned child process tree. Cleanup uncertainty is a blocker. Windows timeout/process-tree and immediate-cancel behavior are fixture-tested; arbitrary detached/reparented processes are not contained. After a crash inspect status, diff, lock owner and recorded child PID.

Every managed verification phase (regular, resumed and final union) persists the current child PID in run state. A private `verification-process.json` also records controller/child identities for standalone `verify`, which has no task run to own that information. Known-live or unknown process identities block run/resume/verify/accept before stale-lock reclamation. The controller identity includes a process start token when available; a reused/unknown child PID is conservatively blocked instead of killed. Same-process instance tokens confirm the current owner without assuming PID identity alone. Status reports `interrupted` when the recorded controller is dead or unconfirmed, including interrupted standalone checks.

Do not kill a process merely because its PID appears in an old record. Inspect its identity and actual activity, stop only confirmed owned work, and verify exit before recovery. Explicit `resume --clear-stale-lock` (or `verify --clear-stale-lock` for interrupted standalone checks) can proceed only after known processes are gone. An unconfirmed cleanup receipt requires deliberate inspection/reconciliation; copying or deleting it to bypass the guard is unsafe. Native hard-kill tests cover persisted identity/status and safe recovery. The initial Windows/Bun probe's verifier exited with its controller; live-orphan refusal is separately tested with a controlled live-process receipt. No Linux orphan reproduction is claimed as a native Windows observation. Spawn-to-record crash windows, power loss and arbitrary detached descendants remain outside the guarantee.

```bash
bun anth.mjs resume --project "../my project"
```

Resume requires the same project, contract, branch, and remaining budgets. It refuses a possibly live prior child. A preflight refusal preserves both the primary and previous run records; it does not rewrite evidence before execution has started. Allowed interrupted changes are reconciled; interrupted/unknown verification reruns before another agent call where possible. It never uses AGY's most recent chat. Unexpected edits, weakened verification, and safety alerts require inspection and a new explicit approval. All edits remain available for review.

`resume --clear-stale-lock` reclaims only a demonstrably dead lock owner. Live/unknown owners are refused. Do not delete an unknown lock just to continue.

State saves flush a pending file and rename, retaining `run.previous.json`. Invalid JSON refuses resume, preserving both files. With no writer or child running, preserve copies of the damaged state and previous snapshot; compare project/branch/contract/checkpoint and deliberately restore the reviewed previous record to `run.json`. Treat evidence as potentially interrupted and reverify. No automatic corruption repair or OS-crash durability guarantee is claimed.

State changed during execution is preserved alongside a controller memory snapshot (`run.recovery.json`) and `state-alert.json`; both resume and new runs are refused while the alert exists. With no active writer or possibly live child, preserve the evidence outside the active state filenames, reconcile the actual files and contract, and deliberately retire the reviewed alert before approving a new run. New runs also refuse a possibly live prior child. Resumed checks that modify source block before another agent attempt. Same-account processes can access these files: this detects accidental drift, not malicious activity behind a security boundary.

State is in the actual worktree Git directory, giving linked worktrees separate locks/records. To run an independent branch queue without colliding with the main checkout, use `anth spawn`:

```bash
bun anth.mjs spawn --project "../my project" --branch feature/other --dry-run
bun anth.mjs spawn --project "../my project" --branch feature/other --tasks "../my project/tasks.json" --run --approve
# After reviewing and merging the branch:
git -C "../my project" worktree remove "../my project-feature-other"
```

`spawn` refuses existing branches, existing target paths, paths inside the main checkout, and missing `--approve`. It never auto-merges, spawns detached daemons, or deletes worktrees. A normal clone carries none of the private Anth state. Moving a whole repository can require reviewed path reconciliation. There is no cross-device exporter or automatic retention cleanup; delete old private records deliberately only after confirming no active run and deciding whether evidence is still needed.

Windows drive-letter and directory-case aliases are resolved through native filesystem canonicalization before project identity comparisons, including saved roots from older runs. A casing difference alone requires no state or configuration rewrite. Different actual project locations remain refused. In a linked worktree, verification files under the original repository's `.git/worktrees/` directory are expected; that path alone is not evidence that a project moved.

## Boundaries

Runner-owned triggers verify managed attempts and completion. Native hooks were exercised in a disposable AGY CLI workspace, including automatic test/checkpoint execution and a harmless tool denial. Ordinary unwrapped chat still relies on agent behavior and project checks; Anth does not enforce every IDE action. Serial writers only; parallel implementation/swarm writes are not offered.

Windows fixtures prove controller/file/process behavior. Separate live synthetic projects verified elevated unsandboxed execution, a three-task batch, actual cancellation/fresh-process resume and controlled failed-check feedback. They do not prove native Anth skill loading, representative application quality, future quota, material review quality, or cost benefits. See the [release evidence](progress.md).

## Optional native readiness and post-compaction hooks

[The session-start hook example](../templates/agy-hooks.example.json) calls [the read-only adapter](../lib/agy-hook.mjs) on AGY CLI `SessionStart`. Replace its two absolute-path placeholders, then merge that named block into a reviewed project `.agents/hooks.json`; do not overwrite existing hooks. No installer performs this merge. Update the reference deliberately if Anth moves.

The `SessionStart` adapter reports saved status, acceptance, stale evidence and check outcomes for up to ten tasks. It does nothing without project configuration. Errors become an explicit unavailable-status message. It ignores stdin payloads and never reads history, writes state, starts work or runs verification. Session-start readiness was live-validated with unchanged source/state; other hook hosts require their own checks.

AGY CLI 1.6.4 `hooks.json` does not currently provide a dedicated `PostCompact` event (`SessionStart`, `PreToolUse`, `PostToolUse`, `PreInvocation`, `PostInvocation`, and `Stop` are the supported events). To prevent workflow drift after `/compact` or automatic compaction, merge [the post-compaction hook example](../templates/agy-post-compact-hook.example.json) alongside `anth-readiness` in `.agents/hooks.json`. It wires `lib/agy-hook.mjs --mode post-compact` onto `PreInvocation`:

- Gates on `invocationNum === 0` (no mid-turn overhead between tool calls) and stores a small debounce file at `<artifactDirectoryPath>/scratch/anth-compaction-state.json` keyed by `conversationId`.
- Triggers only when `initialNumSteps` drops (trajectory compacted) or on the turn immediately following a `/compact` command (or when invoked manually with `--force`).
- Re-injects a bounded (`<= 12 KiB`), secret-redacted, read-only `systemMessage` containing Anth's core preferences/startup rules, `.anth-project.json` summary + live `anth status --format json` when initialized, project `AGENTS.md`, and `docs/HANDOFF.md` if present.
- Works identically under Windows `cmd /c` / PowerShell and Git Bash / `sh -c`. Projects without `.agents/hooks.json` still get the prompt-level post-compaction checklist bundled in `shared/preferences.md` and `shared/skills/anth/SKILL.md`.

Managed verification stays controller-owned. Do not call the lock-taking `anth verify` from an agent hook while the outer controller holds that run lock. User/workspace hook failures can fail open; native hook execution alone is not authoritative completion or containment. See [Google's hook contract](https://antigravity.google/docs/hooks/).
