# Session continuity

Saved history is not automatically supplied to every new conversation. Resuming an existing session within a product differs from moving context to another product. Profile, workspace, selected harness, login account, remote environment, and product version can all affect which sessions appear.

The Anth startup command prepares the current session from the checkout and active project. It does not resume another conversation or import its history. Its readiness summary describes the context available now.

## Supported entry points

| Product | Preferred action | Boundary |
| --- | --- | --- |
| VS Code Copilot Chat | Open the session list/history and select the existing session. Where offered, use Chat: Export Chat. | Workbench export command exists in the installed build; test availability in the actual selected session. Debug logs and trace exports are not sanitized handoffs. CLI resume requires a working CLI and compatible session type. |
| VS Code Codex agent host | Resume from VS Code's sessions UI. | No separate Codex CLI installed on PATH. Do not assume a standalone extension's UI commands apply. Cross-product export/import for this host remains unverified. |
| Google Antigravity extension | Use Search / Pick Conversation (`antigravity.searchConversations`). | Command declared by installed 1.14.0 manifest. Persistence, account sync, and export are not established. Download Logs for Support is not a conversation-transfer API. |
| AGY CLI 1.6.4 | Supported `/resume` picker or explicit `--conversation <id>` after checking local help. | Anth avoids `--continue`, which selects the most recent chat. Native recovery remains untested. See [official conversation management](https://antigravity.google/docs/cli/conversations/). |

See [compatibility evidence and official references](compatibility.md). Anth never writes session databases, translates internal formats, or imports conversation logs.

## Candidate local storage (observations only)

Actual resolved paths were shown only in private diagnostic terminal output. These public examples deliberately use placeholders. Discovery inspected filenames and directory entries, not raw contents, database rows, chat titles, or workspace mapping files.

| Candidate | Likely ownership / uncertainty |
| --- | --- |
| `<VS Code user data>/User/workspaceStorage/<workspace-id>/state.vscdb` | Workspace state for that VS Code data directory. Not exclusively chat. Mapping to private projects was not opened. |
| `<VS Code user data>/User/globalStorage/github.copilot-chat` and `emptyWindowChatSessions` | Extension/user-data and empty-window chat candidates. Presence does not prove all sessions live there. |
| `<VS Code user data>/User/profiles/<profile-id>/...` | Profiles can affect instructions/extensions and storage. The observed reserved `builtin/agents/globalStorage` should not be treated as a user-selected profile or portable format. |
| `~/.copilot/session-state`, `chats`, `session-store.db` | User Copilot runtime candidates. CLI launcher exists without its CLI payload; directories alone do not establish which harness produced them. |
| `~/.codex/sessions`, `archived_sessions`, `state_*.sqlite`, `thread_history_*.sqlite` | User Codex runtime storage candidates; host may also maintain its own session metadata. No database queries or history parsing performed. Custom `CODEX_HOME` can relocate Codex state. |
| `~/.gemini/antigravity/conversations`, `brain`, `conversation_summaries.db` | Google runtime candidates; relationship to current VS Code sessions not conclusively verified. |
| `~/.gemini/antigravity-ide/conversations` and `~/.gemini/antigravity-cli/conversations` | Separate runtime directories observed. Similar names do not establish compatibility, shared state, or permission to migrate them. |

Directory names cannot establish whether remote history exists, whether files are encrypted, account ownership, retention, or whether a new session automatically loads previous context. Authentication files, cookies, and databases remain untouched. A remote workspace may have separate extension-host storage; this local inspection does not describe another laptop or remote host.

## Continue work without another template

For managed tasks, use Anth's `status`/`report` and [task-state recovery](execution.md#recovery). Private state is in the worktree's Git metadata and does not follow an ordinary clone. `resume` supplies the approved task and current repository to a fresh AGY context; it does not resume a product conversation. Another editor can inspect the same record without transcript scraping. A native conversation ID is diagnostic metadata, never proof that context was restored.

Owner-observed Antigravity extension and Copilot conversations retrieved the same accepted task, current evidence and check outcomes through read-only status. Independent checks confirmed unchanged run bytes, commit and source fingerprint. This validates the tested worktree/current profiles, not a clean device, automatic history transfer or execution continuation initiated from every editor. A run's technical `needs_review` status and separate `humanAcceptance: accepted` field must both be reported; acceptance does not grant publication permission. A failed remote PR query leaves remote state unverified.

Prefer the product's supported resume UI. Across products, start with the current repository, branch, commits, project instructions, and PR description. Git records committed work; it does not preserve decisions mentioned only in chat.

If important context exists only in the active conversation, request a short summary when needed. There is no dedicated Anth handoff skill or template. Review the summary for privacy and tell the receiving agent to verify it against the current repository. A summary cannot recreate the full conversation or transfer product memory.

Keep private summaries project-local and explicitly excluded, or deliberately commit a sanitized version in that project. Anth never changes project ignore rules, monitors conversations, or stores project histories in this public repository.

## Post-compaction recovery within a long session

When `/compact` or automatic context compaction summarizes a long AGY session, workflow rules and active run status can drift from memory. Anth handles this in two layers:

- **Prompt-level fallback (always active when installed):** [preferences.md](../shared/preferences.md) and [SKILL.md](../shared/skills/anth/SKILL.md) instruct the agent to re-read project `AGENTS.md`, `docs/HANDOFF.md` (if present), `.anth-project.json`, and read-only `anth status --format json` after compaction before making edits.
- **Optional `PreInvocation` hook:** Because AGY CLI 1.6.4 `hooks.json` has no dedicated `PostCompact` event, [agy-post-compact-hook.example.json](../templates/agy-post-compact-hook.example.json) watches `PreInvocation` (`invocationNum === 0`) for trajectory step drops or a preceding `/compact` command and injects a bounded (`<= 12 KiB`), read-only recovery context bundle. See [execution hooks](execution.md#optional-native-readiness-and-post-compaction-hooks).
