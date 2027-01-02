# Architecture

Anth supplies portable preferences and a bounded reliability layer around existing agents. AGY generates code; Anth decides whether configured checks permit a task to be called verified. Ordinary chat remains ordinary chat. See [execution](execution.md) and [evaluation](evaluation.md).

## Responsibilities

```mermaid
flowchart LR
    Owner[Owner approves scope and budgets] --> CLI[Anth CLI]
    Shared[Preferences and startup skill] --> Editor[Existing editor or agent]
    CLI --> Installer[Owned file installer]
    CLI --> Controller[Serial task controller]
    Controller --> Adapter[AGY adapter]
    Adapter --> AGY[External AGY reasoning and tools]
    AGY --> Source[Project files]
    Controller --> Verify[Independent project checks]
    Verify --> Source
    Controller --> State[Private authoritative run state]
    State --> Reports[Read-only status and evidence reports]
    Controller --> Journal[Local metadata event journal]
    Journal --> Reports
```

The installer owns its manifest, backups and managed copies. Project configuration owns check definitions; approved queues own tasks. The controller owns one current run and archived runs per worktree. Reports and event journals are observations, never alternative completion authorities.

## Installation and initialization

```mermaid
flowchart TD
    Checkout[Checked-out Anth source] --> Preview[Install dry-run]
    Preview --> Conflicts{Unmanaged or modified destination?}
    Conflicts -->|yes| Stop[Stop without overwriting]
    Conflicts -->|no, owner applies| Copy[Copy seven managed files]
    Copy --> Manifest[Private home manifest and backups]
    Project[Selected project] --> Init[Init previews discovered checks]
    Init --> Existing{Configuration exists?}
    Existing -->|yes| Preserve[Preserve existing configuration]
    Existing -->|no| Config[Create project configuration only]
    Config --> Review[Review commands before approval]
```

No engine is copied into a project. Initialization resolves the enclosing Git worktree root, including from a subfolder, and refuses a non-repository before writing. It does not replace the project's README, instructions or ignore file, generate a handoff, install skills, or register a background service. Check discovery is limited to recognized package scripts or root JavaScript test filenames; it does not invent test adequacy.

## Context discovery and instruction loading

```mermaid
flowchart LR
    Product[Product-specific discovery rules] --> Personal[Supported installed personal rule or skill]
    Personal --> Startup[Owner invokes Anth startup]
    Startup --> Readme[Read Anth README and workflow]
    Startup --> Project[Read active project instructions and repository facts]
    Project --> Status[Existing Anth configuration: read-only status]
    Readme --> Ready[Readiness summary]
    Status --> Ready
```

Discovery is product-owned. A new conversation does not automatically inherit another product's chat. Invocation and instruction precedence are constrained by each product's documented behavior; [compatibility](compatibility.md) distinguishes official rules from observed integration. Installed references depend on the Anth checkout remaining accessible.

## Workflow and skills

```mermaid
flowchart TD
    Request[Task request] --> Size{Small or substantial?}
    Size -->|small| Direct[Ordinary implementation and proportionate checks]
    Size -->|substantial| Clarify[Discuss requirements and acceptance]
    Clarify --> Scope[Specification and approved decomposition]
    Scope --> Choice{Managed batch useful?}
    Choice -->|yes| Run[Explicit Anth run approval]
    Choice -->|no| Direct
    Catalog[Active skill catalog] --> Select[Select relevant available skills]
    Select --> Direct
    Select --> Clarify
    Missing[Missing optional skills] --> Fallback[Use ordinary instructions or explicit restoration]
```

Workflow mappings live in readable instructions and the seven-character crew registry (`shared/crew/` and [lib/crew.mjs](../lib/crew.mjs)), inspected read-only via `anth crew`. For managed queues, optional task `role` and `model` fields flow from `anth plan` into role-tailored prompts and model fallback inside `anth run`, while `anth reflect` mines saved traces read-only to propose structural checks first and concise rules last. Skills remain optional and product-loaded; source records do not install or activate them. Core fixture execution requires no external skill pack.

## Adapter boundary

```mermaid
flowchart LR
    Controller[Controller] --> Contract[Attempt callback contract]
    Contract --> Native[Default AGY adapter]
    Contract --> Fixture[Injected deterministic test callback]
    Native --> Policy[Saved execution policy and elevation detection]
    Policy --> Process[Bounded owned process]
    Process --> Filter[Discard conversation and tool content]
    Filter --> Result[Status, usage, duration and classified blocker]
    Result --> Controller
```

The callback receives project root, prompt, execution choice, model, timeout, cancellation signal and spawn callback. It returns status and optional reason, usage and duration. Only AGY is a live managed adapter. Codex and Copilot configure/read context; they are not advertised as execution adapters. An injected callback is a test mechanism, not evidence of provider interoperability.

## Ralph-inspired loop and verification

```mermaid
flowchart TD
    Approved[Approved tasks, checks and budgets] --> Preflight[Reconcile branch, files, policy and locks]
    Preflight --> Eligible[Select dependency-ready task]
    Eligible --> Budget{Budget and prerequisites available?}
    Budget -->|no| Block[Persist blocker and stop]
    Budget -->|yes| Attempt[Fresh bounded AGY invocation]
    Attempt --> Scope{Allowed changes and valid result?}
    Scope -->|no| Block
    Scope -->|yes| Checks[Selected checks plus previously verified task checks]
    Checks --> Passed{Required checks pass without source mutation?}
    Passed -->|no, retry remains| Feedback[Persist correction and failure feedback]
    Feedback --> Budget
    Passed -->|no, exhausted| Failed[Fail task and block dependents]
    Failed --> Eligible
    Passed -->|yes| Verified[Persist verified task]
    Verified --> More{Eligible work remains?}
    More -->|yes| Eligible
    More -->|no| Union[Final union verification]
    Union --> Review[Needs review if all required outcomes pass]
    Review --> Human[Separate human acceptance]
```

Permanent/systemic failures and safety blockers stop; a failed task can still leave independent tasks eligible. An agent's success text is insufficient. Optional failed checks remain visible. Approved `allowNoChange` tasks can verify existing work; otherwise no implementation change triggers correction.

## States and persistent relationships

```mermaid
stateDiagram-v2
    [*] --> pending
    pending --> running
    running --> verifying
    running --> correcting: no changes
    verifying --> verified: required checks pass
    verifying --> correcting: checks fail
    correcting --> running: budget remains
    correcting --> failed: exhausted
    running --> blocked: safety or provider blocker
    running --> canceled: cancellation
    verifying --> canceled: cancellation
    pending --> blocked: dependency or budget
    canceled --> pending: reviewed resume
    failed --> pending: eligible resume within saved limits
    verifying --> pending: interrupted verification
```

This diagram summarizes task transitions; run status is separate (`running`, `needs_review`, `blocked`, `failed`, `canceled`). Resume can retain exhausted tasks rather than retry them. Final union failure blocks review readiness even after individual checks passed.

```mermaid
erDiagram
    PROJECT_CONFIG ||--o{ CHECK : defines
    APPROVED_QUEUE ||--|{ TASK : contains
    TASK }o--o{ CHECK : selects
    RUN ||--|{ TASK_STATE : records
    RUN ||--o{ CHECK_EVIDENCE : retains
    RUN ||--o{ EVENT : observed_by
    RUN ||--o| ACCEPTANCE : may_receive
    TASK ||--|| TASK_STATE : instantiated_as
    PROJECT_CONFIG ||--o{ RUN : contract_hash_binds
```

| Artifact | Owner and location | Sharing rule |
| --- | --- | --- |
| Personal manifest, policy and backups | Current user's `~/.anth/` | Local; credentials never synchronized |
| Project contract | Project `.anth-project.json` | Track only after removing machine-specific paths and reviewing commands |
| Approved queue | Explicit `--tasks` JSON path; tasks embedded in run state | May be tracked in its project after privacy review |
| Current run | `<worktree-git-dir>/anth/run.json` | Canonical local execution state; HEAD/index/file baseline, check evidence and managed child PID; flushed pending file then rename |
| Verifier ownership | Same directory, `verification-process.json` | Process recovery receipt, including standalone checks; not task-completion authority |
| Previous and archived runs | Same private worktree directory | Recovery/evidence; never silently relabel failures |
| Event journal | Same directory, `events/<run-id>.jsonl` | Append-only observations; partial/lost events do not authorize completion |
| Trace logs | Same directory, `traces/<run-id>/` | Redacted, deduplicated tool-call traces (`<= 256 KiB`) written on failure by default or with `--trace`; `report` exposes counts/metadata only and `anth trace` provides a read-only local viewer |
| Markdown/CSV/JSON report | stdout or explicit caller redirect | Derived; review before sharing |

No `.harness/` is created. These are the target contract's existing equivalents, with one canonical run state. Git metadata is per worktree and is absent from a normal clone. This is execution recovery on this checkout, not cross-device state synchronization.

## Interruption and recovery

```mermaid
flowchart TD
    Interrupt[Ctrl+C, timeout or interrupted controller] --> Stop[Terminate owned child process tree where confirmed]
    Stop --> Persist[Preserve state, source edits and evidence]
    Resume[Explicit resume] --> Lock[Check lock owner and prior child]
    Lock --> Identity[Check project, branch, HEAD, index, contract and fingerprints]
    Identity --> Reconcile[Reconcile allowed interrupted changes]
    Reconcile --> Recheck[Rerun interrupted or unknown verification]
    Recheck --> Continue[Continue within original limits]
    Identity -->|mismatch| Refuse[Refuse and preserve evidence]
    Lock -->|live or unknown owner| Refuse
```

Installer repair and execution recovery remain separate. Invalid JSON, state tampering and unexpected source changes need deliberate reconciliation; there is no automatic destructive repair. See [recovery procedures](execution.md#recovery).

Verifier/agent ownership is checked before reclaiming a stale writer lock. All managed verification phases persist the current PID, while a separate private process receipt covers standalone verification. Controller identity distinguishes running from interrupted status; unknown/reused child identity blocks recovery conservatively. Acceptance validates exact check coverage and revision bindings, not just a saved `passed` label. Incomplete evidence can be preserved and rechecked on explicit resume; unknown legacy Git baselines need new approval. See [hardening evidence](../evaluation/hardening.json).

## Native swarm

```mermaid
flowchart LR
    Owner[Owner approves independent delegated work] --> Agent[External agent and compatible native tools]
    Agent --> Reader[Native delegated read or analysis]
    Reader --> Agent
    Agent --> Review[Review returned evidence]
    Anth[Anth serial controller] --> Own[Own one writer and verification]
```

Native read delegation has scoped experimental evidence. Anth remains serial per worktree; to run independent queues concurrently without colliding on files, branches, or `run.lock`, use `anth spawn` to create isolated linked Git worktrees (each with its own `<worktree-git-dir>/anth/` state), `anth worktrees` to inspect them read-only, and `anth clean --approve` to remove finished worktrees without deleting Git branches. Anth does not auto-merge branches or run detached background daemons.

## Trust boundary

```mermaid
flowchart TD
    Public[Public Anth sources and sanitized examples] --> Install[Reviewed local installation]
    Owner[Owner] --> Approval[Scope, commands, budgets and execution policy]
    Approval --> Local[Same-account controller, agent and project checks]
    Local --> Files[Same-account filesystem and network permissions]
    Local --> Private[Private run records and command output]
    Private --> Projection[Explicit metadata-only projection]
    Projection --> Share[Reviewed report]
```

Path checks, locks and fingerprints detect accidental drift. They do not sandbox hostile same-account code. Elevated unsandboxed execution is reported and requires persistent personal opt-in; it is never represented as isolated. Configured checks execute project code. Detached processes and arbitrary code can exceed controller guarantees.

## Observability design decision

Two approaches were considered: derive everything from current state, or append metadata events after existing state saves. Current state cannot reconstruct overwritten attempts, so the second was selected without making a second state authority. The controller remains in [run.mjs](../lib/run.mjs); the projection is [events.mjs](../lib/events.mjs); pure calculations are [metrics.mjs](../lib/metrics.mjs). No database, service or provider abstraction was added. The owner requested this phase; this implementation choice is documented for review, not claimed as separately owner-approved.

Journal writes follow state saves and are not transactionally coupled or independently fsynced. A crash can leave a gap or partial line. Reports mark unavailable/incomplete journals and do not reconstruct missing history. Per-check durations are recorded, but result timestamps are the enclosing verification batch's finish, not exact individual check finish times. Human interventions and semantic completion claims cannot be inferred from this journal and remain unavailable.
