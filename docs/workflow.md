# Personal development workflow

Use this as the default routine across projects. Adjust the amount of planning, testing, and review to the change. Keep each project's architecture, commands, branch policy, and signing requirement in that project.

The installed Anth preferences contain the short version of this routine and the preferred skill names. The [Anth startup skill](../shared/skills/anth/SKILL.md) reads the checkout's README and follows this guide when needed for the task. The installer adds local checkout links to its managed files; it does not copy this whole guide into projects. Reading the README directly also provides the workflow and skill choices. Third-party skill bodies remain outside Anth. See [the selected skills](skills.md) and [restore checklist](restore-skills.md).

## Before work: initialize the session

Invoke the Anth skill from the active project's agent, or direct the agent to Anth's README. Startup reads that README, understands the project context, learns the workflow and preferences, checks relevant skills and companions, and helps restore missing ones when requested. It ends with a readiness summary. The skill is installed at user scope once per laptop; no Anth directory is required in each project.

The steps below describe work after the user requests it. Plain startup does not create a branch or implement a feature. A combined request can authorize startup and work together without another confirmation.

## 1. Understand the task

Inspect the current repository, instructions, branch, and working-tree changes. State the desired behavior and how to check it. Preserve unrelated edits.

Use `bro` when an explanation needs plain language. Use `grill-me` and its companion `grilling` when important design choices remain unsettled. A small, clear fix can proceed without an interview or a separate plan document.

For a major feature, use `to-spec` to settle behavior and `to-tickets` to break the agreed specification into measurable tasks when available. Normal discussion, a written specification, and task decomposition are supported fallbacks. Check AGY's active catalog for built-in versus plugin command collisions. Missing optional skills do not authorize downloading unknown tools.

Choose the tracker explicitly before using planning skills. The inspected Pocock skills can publish tracker items; a planning request is not permission to publish externally. A local-only request can specify a spec under `.scratch/<feature>/spec.md` and one numbered file per ticket under `.scratch/<feature>/issues/`, with blocking edges and measurable acceptance criteria. Decide deliberately whether to track those project files; Anth does not change project ignore rules. This local spec/ticket/implementation path passed a small native AGY exercise. See [the evidence and limits](progress.md#local-external-workflow-and-live-follow-up).

State commit and publication permission explicitly when invoking external workflows. The inspected `implement` skill ends with a commit instruction; a request such as “implement and test, but do not commit or publish” overrides that default. Anth's controller also prohibits commits within its managed attempt. A generated PR description remains a draft: check every before/after claim against the actual baseline and checks.

Known approved batches may use the [managed execution controller](execution.md). Initialize only when useful, approve real check commands and task scope, then let the controller verify and correct within recorded limits. Ordinary chat edits need no queue. Inspect `status`/`report` and the actual diff; technical verification does not replace owner acceptance. Native AGY `/anth` readiness and read-only progress awareness passed; see the [release checklist](progress.md) for other editor and application-scale gates.

## 2. Choose the branch

Use one feature or fix per branch and PR. Continue related corrections on their existing branch. Start unrelated work on a separate branch based on the project's intended integration branch.

Use `feature/<short-name>` for new functionality and `fix/<short-name>` for corrections unless the repository already uses another convention. For example, one branch can add a search filter while another fixes a popup dismissal bug. These prefixes are personal conventions, not requirements imposed by GitHub.

Check for an existing branch or PR before creating a duplicate. Keep the default branch stable. Do not reset, discard edits, or rewrite shared history to make switching branches convenient.

GitHub's [branch-based flow](https://docs.github.com/en/get-started/using-github/github-flow) describes branches, changes, PR review, and merge. Keep unrelated changes in separate branches so each PR can be reviewed on its own.

## 3. Implement the agreed change

Prefer the smallest readable change that solves the task. Follow the project's scripts and conventions. Use TypeScript guidance for TypeScript work and the relevant UI skills for interface work.

Use `implement` for agreed implementation work when available. Its observed companion requirements include `tdd` where possible and `code-review`. Use `swarm` only when separate tasks can run independently and the current agent supports delegation. A single small fix does not need parallel workers.

## 4. Validate and clean up

Run checks relevant to the change. Obtain commands from the project instead of assuming a framework. Use browser checks when the changed behavior needs UI validation. Keep tests and CI proportionate to the project and risk.

Use `ponytail-review`, `vibe-security`, and `unslop` for pre-PR bloat cleanup, security checks, and prose/UI anti-slop when those skills are available. Inspect the final diff for accidental files and unrelated changes. Rerun affected checks after cleanup changes behavior. Report passes, failures, and checks that did not run.

## 5. Commit with the project's signing policy

Create focused commits that explain the change. Stage the intended files, then inspect the staged diff before committing.

Use signed commits for projects the owner identifies as big. Follow explicit signing requirements in other projects too. Do not classify a project by an invented line-count threshold. Record the owner's choice in that project's instructions. If the requirement is unclear when a commit is needed, settle that question before creating the commit.

Use the existing local signing setup. When signing is required, the documented explicit command is:

```powershell
git commit -S -m "Describe the focused change"
```

Run that command only after staging and reviewing the intended changes and confirming that the signer is configured. It creates a commit. It is not part of Anth installation. A sign-off is different from a cryptographic signature. GitHub documents [commit signing](https://docs.github.com/en/authentication/managing-commit-signature-verification/signing-commits) and [signature verification](https://docs.github.com/en/authentication/managing-commit-signature-verification/about-commit-signature-verification).

If signing fails or the device has no signer, report the blocker. Keep the work available for review. Do not create an unsigned substitute, disable a signing requirement, or silently change signing methods.

On another laptop, configure the owner's approved signing method separately. Anth carries the signing preference, not the keys, account registration, passphrases, or trust configuration. A signed local commit does not by itself establish GitHub's verification status. Check that status on GitHub when required by the project.

## 6. Prepare and review the PR

Keep the PR scoped to its feature or fix. Explain the problem, resulting behavior, validation, and material limitations. Use before-and-after evidence when it helps the reviewer. Use `pr` for the description when available. The observed skill supplies a PR-body template; it does not create or merge a PR by itself.

Address relevant review findings on the same branch. Run the project's required checks. Follow its review and merge rules, including signing requirements for the chosen merge method. Anth does not configure branch protection, enforce signatures on GitHub, or grant permission to bypass required checks.

## 7. Explain the result and preserve project context

Explain what changed, why it matters, and what was checked in plain language. State the remaining limitations.

Keep durable technical decisions in the project and relevant validation in the PR. When switching agents or devices, start with the current repository and use the product's resume UI when possible. Request a short conversation summary only if useful context is missing from those records. See [session continuity](continuity.md).
