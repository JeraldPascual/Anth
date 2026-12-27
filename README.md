# Anth

My preferences, skills, and development workflow across projects and Windows laptops, with a small controller for approved AGY tasks.

**Plain JavaScript and Bun. Git Bash or PowerShell. No package dependencies, administrator privileges, Docker, or WSL.**

Anth configures existing agents and checks their work. AGY remains the execution engine. Small edits stay ordinary chat requests; approved larger work can use persistent tasks, bounded correction, and actual project checks.

Continuing development in a fresh agent? Read [AGENTS.md](AGENTS.md) and [the development handoff](docs/HANDOFF.md). It records the actual milestone, capability limits, Git snapshot, evidence and next proposed task without requiring the original conversation.

Skills and prompts describe how an agent should work. They cannot independently prove that its changes pass tests or preserve a recoverable task record. Anth adds those checks and records around explicitly approved work.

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

**Status:** The owner accepted the local Windows/AGY harness MVP on 2026-12-27, with the documented limits. Approved batches run with automatic checks, bounded correction, persistent progress and fresh-session recovery. Both the generated API/UI pilot and the existing-project tooling pilot have owner acceptance. Antigravity and Copilot startup and read-only continuity passed in the tested profiles.

| Master-prompt milestone | Current result |
| --- | --- |
| Foundation and assisted harness | Passed in the documented native Windows scope. |
| Local delegated batch | Passed with the saved personal elevated/unsandboxed opt-in; no OS containment. |
| Portability | File restoration, another stack and separate-user-data editor startup passed; full Windows-account/second-device restoration is owner-deferred and unverified. |
| Acceptance and remaining limits | Local MVP accepted. Individual project-task acceptance remains separate. External workflow limits and comparison results are documented; restoration and remote CI remain unverified. Publication requires separate authorization. |

Elevated execution is blocked by default and supported through an explicit persistent personal opt-in. Anth requires no Windows or UAC changes. See the [proof checklist and remaining conditions](docs/progress.md) for evidence and limits.

## Get started

Install Bun, Git, and your chosen agents separately. Bun 1.4.5 and Git 2.55.0.windows.5 were tested. AGY CLI 1.6.4 is needed only for managed execution; Copilot and Codex are optional integrations. Authentication stays in each product.

Open a terminal in this checkout. A non-administrator terminal is the safer default; the opt-in below supports an explicitly authorized elevated environment.

```bash
bun anth.mjs doctor
bun anth.mjs install --dry-run
bun anth.mjs install
```

Review the preview before applying. These commands work in Git Bash and PowerShell. No `bun install` or remote install script is needed.

Installation copies seven owned files beneath the current user's home:

| Destination | Purpose |
| --- | --- |
| `.codex/AGENTS.md` | Codex preferences and checkout references |
| `.copilot/instructions/anth.instructions.md` | Copilot preferences and checkout references |
| `.agents/skills/anth/SKILL.md` | Startup skill in documented Codex and AGY discovery scope |
| `.copilot/skills/anth/SKILL.md` | Copilot startup skill |
| `.gemini/config/rules/anth.md` | AGY personal rule with `always_on` trigger |
| `.anth/bin/anth` and `.anth/bin/anth.cmd` | Small Git Bash and Windows command launchers pointing to this checkout |

These locations are documented. Native AGY CLI `/anth` is live-validated. The owner also exercised fresh Antigravity VS Code extension startup, with project facts and unchanged files independently checked. Copilot skill selection and separate-project readiness were also owner-observed, with marker/branch and unchanged source independently verified. Anth preserves unmanaged files and refuses conflicting edits. It never replaces a settings file, installs extensions, changes global permissions, or installs third-party skills. See [product identities and precedence](docs/compatibility.md).

Installed references point back to this checkout. Keep it available; after moving it, run update from the new location. The private ownership manifest and backups live under `~/.anth/`.

For the optional short command, add your user's `.anth/bin` directory to **user PATH**, then reopen terminals. On Windows, open **Edit environment variables for your account → User variables → Path → Edit → New**, enter `%USERPROFILE%\.anth\bin`, and save. No administrator/system PATH change is needed. Then `anth --help` and `anth doctor` work from project directories. Anth does not edit PATH or shell profiles. Without this step, keep using `bun` with the quoted path to this checkout's entry point.

The launcher is included by the next install/update; existing personal installations are not updated by developing this repository. Uninstall removes only unchanged owned launcher files; remove the manual PATH entry yourself if no longer needed.

## Remember a personal execution choice

To explicitly permit elevated, unsandboxed AGY execution on your trusted personal machine:

```bash
bun anth.mjs policy --allow-elevated --execution unsandboxed --dry-run
bun anth.mjs policy --allow-elevated --execution unsandboxed
```

This writes only Anth's private `~/.anth/execution.json`. It changes no Windows/UAC/terminal settings or global AGY settings. Elevation stays detected and reported. Subsequent runs use this saved choice without another elevation approval; task scope and budgets still need approval. Other users with no policy keep supervised mode and an elevation block. The file belongs to the user, not to a project or public checkout.

Inspect or revoke the choice:

```bash
bun anth.mjs policy
bun anth.mjs policy --disallow-elevated --execution supervised
```

Changes retain a previous policy snapshot. `--destination` supports a temporary home for testing. Uninstall preserves this separate personal choice; revoke it explicitly when desired. This opt-in grants real Administrator-level host access when the terminal is elevated; it does not simulate lower privileges or provide containment.

## Start a session

Open the project and invoke Anth through the product's skill picker: `/anth` where available in AGY or Copilot, or `$anth` in Codex products supporting skill mentions. If discovery is unavailable, direct the agent to this README using its local path.

Startup reads Anth, understands the project and preferences, checks relevant skills, and reports readiness. When project configuration exists, it also reads current Anth task status without starting or resuming work. Plain startup starts no work. A combined request can authorize work immediately:

```text
Use Anth, then fix the popup dismissal bug on its own branch.
Run the relevant checks. Do not commit or push.
```

Reading this README does not install skills or load past conversations. The [startup skill](shared/skills/anth/SKILL.md) is an entry point; current project instructions and Git state still matter. AGY plugin skills can be explicitly invokable while absent from automatic model selection. Check enabled provider metadata and the picker before treating them as missing; see [skill readiness](docs/skills.md#current-agy-provider-observations).

## My workflow

1. Understand the task, project instructions, branch, and existing changes.
2. Use one feature or fix per branch and PR, following project conventions.
3. Implement the smallest useful change with relevant available skills.
4. Run proportionate checks, clean up, and review the actual diff.
5. Prepare a focused PR. Use signed commits for big projects and wherever project policy requires them.

A button color change needs a direct edit and targeted check. A major feature can use `grill-me` or discussion, `to-spec` or a written specification, then `to-tickets` or task decomposition. Approve measurable scope before delegating. Missing skills have ordinary planning/review fallbacks.

Other preferred skills include `bro`, `ponytail`, `typescript-best-practices`, `diagnosing-bugs`, `implement`, `swarm`, the selected `better-*` UI skills, `deslop`, `ponytail-review`, and `pr`. Their bodies stay with their publishers. See [sources and companions](docs/skills.md) and [restoration](docs/restore-skills.md).

## Use the controller when it helps

Run from the Anth checkout, pointing at the project's Git repository. Initialization finds its Git worktree root even from a subfolder; it refuses non-repositories. Ordinary chat edits need no initialization or queue.

```bash
bun anth.mjs init --project "../my project" --dry-run
bun anth.mjs init --project "../my project"
```

Review the generated `.anth-project.json`: commands, arguments, working directories, timeouts, protected verification files, and signing policy. Discovery proposes commands without executing them. Add appropriate checks if none were detected. Then approve and verify:

```bash
bun anth.mjs init --project "../my project" --approve-checks
bun anth.mjs verify --project "../my project"
```

For an approved task queue, first review the [execution contract and example](docs/execution.md):

```bash
bun anth.mjs run --project "../my project" --tasks "../my project/tasks.json" --branch fix/approved-batch --approve
bun anth.mjs status --project "../my project"
bun anth.mjs resume --project "../my project"
```

The default AGY mode requests review. Headless actions needing unavailable approval may be denied; Anth records the blocker. `--execution unsandboxed` separately opts into broad host access for approved trusted work. Both current modes lack OS containment. This Windows build cannot provide AGY's sandbox; Anth offers no sandboxed mode yet.

The controller runs serial tasks, verifies independently, feeds failures back within hard limits, and stops at `needs_review`. Inspect `git diff`, `git diff --cached`, recent commits, and the running application. `accept --approve` records human acceptance separately. The controller does not commit, push, publish a PR, or merge. It detects unauthorized local HEAD/index changes and refuses completion; an unsandboxed agent is not technically prevented from making Git or external changes.

Progress lives in the worktree's private Git metadata. Another terminal/editor can inspect it through `status` or `report`. `resume` uses the approved task snapshot and actual files with fresh agent context, without importing a chat.

An optional [AGY session-start hook](docs/execution.md#optional-native-readiness-hook) can supply a read-only progress summary automatically. The [example](templates/agy-hooks.example.json) is a reviewed project-level opt-in, not an installer change. It never starts tasks or grants publication permission.

## On the next device or project

**Next laptop:** clone Anth, install prerequisites separately, preview/install personal files, restore selected external skills, and verify the active catalog. Restore signing separately. Execution opt-in is private to the user/device and does not follow a clone; another device starts with the safer default. No credentials or history travel through Anth. Separate-user-data editor startup passed using existing user-level Anth files; clean Windows-account/second-device restoration remains untested.

**Next project:** use existing project instructions and commands. Run `init` only when managed verification/tasks help. It creates one configuration file and preserves documentation and work. Optional [README](templates/README.md) and [instructions](templates/AGENTS.md) templates are starting points, never automatically copied.

Project configuration may be deliberately tracked after review. Private run records do **not** follow a normal clone or sync automatically. For a device move, preserve the repository/diff and deliberately review any private state transfer. Automatic history/state synchronization is outside the current implementation.

## Update, remove, recover

After reviewing checkout updates:

```bash
bun anth.mjs update --dry-run
bun anth.mjs update
bun anth.mjs uninstall --dry-run
bun anth.mjs uninstall
```

Edit [preferences](shared/preferences.md) or [startup instructions](shared/skills/anth/SKILL.md), then update. External skills have their own deliberate update process.

<details>
<summary>Temporary installs, conflicts, backups, and interrupted operations</summary>

Try a disposable home without touching real configuration:

```bash
bun anth.mjs install --destination "./.local/review home" --dry-run
bun anth.mjs install --destination "./.local/review home"
bun anth.mjs uninstall --destination "./.local/review home" --dry-run
```

Use the same destination for later commands. Relative/Windows paths work in either shell; convert absolute Git Bash paths with `cygpath -w` when needed. This tests copying, not live loading.

Anth preflights state/target paths, refuses links and junctions, checks ownership hashes, and plans before mutation. Unmanaged files are never adopted, even if identical. Locally changed managed files block update/uninstall; preserve and reconcile them manually. Do not delete the manifest to bypass conflicts.

Original bytes are backed up under `.anth/backups/<operation-id>/<relative-path>` before replacement/removal. Copy a backup to a review location and compare before restoring. Restoring old bytes may conflict with the current manifest. Uninstall retains backups and removes only unchanged managed files, never whole agent directories.

An interrupted operation leaves `.anth/operation.json`. Preview rollback, then apply:

```bash
bun anth.mjs repair --dry-run
bun anth.mjs repair
```

Repair verifies before/after hashes and backup bytes. Unexpected edits stop recovery. `repair --clear-stale-lock` reclaims only a demonstrably dead owner; live/unknown owners are refused. Include `--destination` for temporary installations. This is recoverable file management, not a full filesystem transaction or a sandbox against hostile races.

Version-1 manifests remain supported. Unchanged Anth-owned retired handoff skills are backed up/removed; unmanaged or edited copies are preserved/refused. No handoff template or history importer is included.

Custom `CODEX_HOME`, `AGENTS.override.md`, VS Code profiles, and higher-priority AGY skills can affect loading. Use reviewed manual integration when defaults differ. The installer manages no hooks, MCP, authentication, permission settings, or signing keys. An optional project-local AGY readiness hook is available in the execution guide. [Task-state recovery](docs/execution.md#recovery) is separate from installer repair.

</details>

## Structure and validation

| Location | Owns |
| --- | --- |
| [anth.mjs](anth.mjs) | CLI and installer |
| [lib/](lib/) | File safety, checks, task controller, subprocesses, AGY adapter |
| [shared/](shared/) | Preferences and Anth startup skill |
| [docs/](docs/) | Workflow, execution, sources, continuity, compatibility, release evidence |
| [templates/](templates/) | Optional project documentation |
| [tests/](tests/) | Disposable Windows fixtures and fake-agent tests |
| [evaluation/](evaluation/) | Reproducible fixture runner, sanitized live observations and generated reports |

```bash
bun test --timeout 30000
```

Tests start no AGY model and alter no real agent configuration. Windows is the tested platform; Linux/macOS and Node runtime support remain unclaimed. A Windows GitHub Actions workflow is included; remote CI and merge protection remain unverified/unconfigured.

One optional second-stack test uses Python if already installed and skips otherwise. Python is not required by Anth's CLI.

No background service, scheduled task, external analytics, credential sync, automatic extension installation, or dashboard. Execution metadata stays local. The [local settings example](anth.local.example.json) is optional private notes, not executable configuration.

## Evidence and architecture

The [architecture diagrams](docs/architecture.md) show ownership, instructions, the execution loop, state, recovery and trust boundaries. Anth keeps its project configuration in `.anth-project.json` and private execution state under the worktree's Git directory — no duplicate `.harness/` directory or engine copy is placed in target projects.

```bash
bun anth.mjs report --project "../my project" --format markdown
bun evaluation/evaluate.mjs --fixtures
bun evaluation/evaluate.mjs --render-observed --check
```

The first command reads existing evidence; the second creates disposable, model-free evaluation projects; the third checks that committed charts/reports match their data. See [metric definitions and methodology](docs/evaluation.md), [recorded results](evaluation/summary.md), and the [approved existing-project case study](docs/case-study.md).

Three recorded direct-AGY/Anth task pairs passed in both arms; direct AGY was faster in all three. This establishes no general correctness, speed or cost advantage. Parallel speedup, unknown interventions and absent historical measurements are reported as unavailable. Fixtures test the controller, not model performance. The optional live evaluator requires an explicit quota-spending command and was not run during this phase.

Release-hardening checks cover HEAD/index drift, complete persisted verification evidence, and verifier recovery after controller death (see [hardening evidence](evaluation/hardening.json) and [tests/audit.test.mjs](tests/audit.test.mjs)). Older records lacking an index baseline remain readable but stale; review the current Git state and use a new approved verification run rather than silently treating old acceptance as current.

## Contributing

Keep changes focused and use temporary destinations for installer/controller work. Run the relevant Bun tests and the full suite before proposing a safety-sensitive change. Regenerate evaluation artifacts when their source data changes and preserve unsuccessful results. Keep credentials, raw histories, private workspaces and machine paths out of public files. Installation and platform support claims need observed evidence. No new dependency, service or provider adapter is needed for ordinary contributions; public license selection remains pending owner review.

See [workflow](docs/workflow.md), [execution](docs/execution.md), [compatibility](docs/compatibility.md), [continuity](docs/continuity.md), and the [release checklist](docs/progress.md).
