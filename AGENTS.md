# Anth development

Start a fresh Anth development session by reading [docs/HANDOFF.md](docs/HANDOFF.md). It identifies the current milestone, evidence, limits and continuation queue. Then inspect the actual Git state and relevant source before changing anything. Treat earlier prompt briefs as historical requirements; continue the current approved work rather than restarting their initial implementation instructions.

Use [development.md](docs/development.md) for commands, testing, capability evidence and AGY environment checks; [architecture.md](docs/architecture.md) for ownership; [workflow.md](docs/workflow.md) for the owner's proportionate skill workflow. Read [roadmap.md](docs/roadmap.md) when choosing a new task. Proposed tasks are not execution approval.

Preserve the existing working tree. This handoff began on `feature/anth-harness` with no HEAD commit, no staged/tracked files and all source untracked. Confirm that snapshot; preserve existing work and identify your later changes separately. Commit, push, reset, stash, merge, deployment and personal configuration updates require applicable explicit authorization. Keep private inputs, credentials, raw histories and `.local/` out of public artifacts.

Keep the Bun/JavaScript, dependency-free, Windows-first implementation and the current CLI/state ownership. Small edits use ordinary chat and proportionate checks. Substantial work can use Grill Me → To Spec → To Tickets → Implement → Review, with plain-document fallbacks and interchangeable skill packs. Use independent verification as evidence; human acceptance remains separate. Check active skill providers before claiming activation. An external skill's default commit step does not override the owner's permission boundary.

Honor the saved local execution/elevation policy. It is standing authorization for that environment, not OS containment. Preserve safer defaults for other users. No Windows/UAC changes, Docker, WSL, paid service or new infrastructure is needed for continuation.

Validate changed behavior with relevant Bun tests in temporary fixtures. Safety changes require the complete native suite; documentation-only changes need link/example/evidence checks. The latest measured runtime suite and its source hashes are recorded in [evaluation/hardening.json](evaluation/hardening.json). Report what actually ran and remaining limitations.
