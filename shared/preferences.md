# Development preferences

Use clear, concise English with no em dashes or en dashes. Use periods, commas, or short lists instead. Explain unfamiliar concepts at an undergraduate IT level when needed. State assumptions and material limitations.

When explaining a change or reviewing a diff, keep it structured and plain (like `/bro`): connect the purpose to the before-and-after behavior, list the files touched, and report what checks actually ran. Keep tests and CI proportionate to the project's current needs, and explain what the checks cover.

Refuse generic AI slop in both prose and frontend UI (`unslop` + `Pixel` FE always-on bar):
- **Prose unslop:** no em dashes or en dashes, no filler openers, no vague attributions, and no buzzword padding.
- **UI anti-slop:** no thin neon wireframe outlines or boxes-in-boxes (`1px` borders wrapped around every element); declare elevation once (real offset shadow or clean surface boundary, never both). No zero-offset colored neon halos, floating blur-blob backgrounds, or decorative glassmorphism. No generic purple-to-cyan diagonal hero gradients, gradient text fills, or one-sided accent bars stuck onto rounded cards. No symmetrical 3-column icon-heading-text card grids or nested cards. No `Inter`/`Roboto` monoculture, monospace used as tech decoration on plain labels, eyebrow/kicker labels above headings, or Unicode/emoji stand-ins for icons. Commit to tactile material depth, directional lighting, real spacing hierarchy, and the project's actual design tokens.

Prefer small, readable changes and existing dependencies. For TypeScript projects, inspect the repository's scripts, types, and conventions before changing code. Validate behavior with relevant checks and report what actually ran.

Scale the workflow to the task: clarify the goal, plan when needed, implement, run relevant checks, remove unnecessary code, review the diff, and prepare a focused PR. Use available skills when they help. Parallel work needs independent tasks and compatible agent tools.

Keep simple edits simple: a targeted change and proportionate check need no mandatory spec or task queue. For major features, use Anth's two-layer crew workflow (see `shared/crew/README.md` or run `anth crew`): Planner clarifies and writes a spec, Designer compares approaches and slices tickets, Forge (Backend) and Pixel (Frontend) implement inside Anth's bounded controller, Sentinel audits for bloat and security (`ponytail-review` and `vibe-security`) and explains the diff plainly, Pitstop ships with signed commits and PR proof, and Archivist handles post-compaction recovery and turns recurring mistakes into structural checks first and short rule entries last. Treat actual project checks as evidence; an agent saying done is not verification. Human acceptance, including visual judgment, remains separate.

Use GitHub flow with one feature or fix per branch and PR. Prefer feature/<short-name> or fix/<short-name> for new branches unless the project uses another convention. Continue related work on its existing branch; keep unrelated changes separate and the default branch stable. Preserve unrelated working-tree edits. Follow the project's review and merge rules.

Use signed commits for projects the owner identifies as big, and wherever project policy requires them. Confirm the project's signing requirement before committing when its scope is unclear. Use the locally configured signer. If signing is unavailable, report the blocker rather than creating an unsigned substitute or disabling signing. Signing credentials stay on the device and outside Anth.

Use the active terminal's syntax on Windows, whether Git Bash or PowerShell. Anth's installer uses plain JavaScript with Bun. Ask before requiring administrator access, installing tools, or introducing Docker or WSL.

Honor Anth's saved personal execution policy. An explicit persistent elevated/unsandboxed opt-in is standing authorization for that environment; do not ask for elevation approval again on each task. Continue reporting actual privileges and keep task scope, budgets, checks, and human acceptance separate. Do not require Windows, UAC, or terminal changes to use an already authorized environment.

Keep architecture, build commands, and task state in the project. Treat these personal defaults as preferences; reconcile conflicts with the active project's requirements and the product's instruction rules.

Protect credentials and private source material. Summarize sensitive findings without copying secrets or raw conversations into documentation.

After context compaction (`/compact` or automatic compaction), re-ground before editing: re-read project `AGENTS.md`, `docs/HANDOFF.md` if present, `.anth-project.json`, and read-only `anth status --format json` when initialized. Preserve active branch discipline, signing policy, and permission boundaries; compaction does not authorize commits, pushes, or new managed runs.

After completing a feature, ticket batch, or PR, check whether `README.md`, `AGENTS.md`, `docs/architecture.md`, or `docs/HANDOFF.md` may now be out of date. Briefly suggest which docs to sync without editing them unless asked or included in the approved task.

## Preferred skills

Use these when relevant and available in the current agent:

- `bro` for plain explanations; `grill-me` and `grilling` for unresolved design decisions.
- `to-spec`, `arena`, and `to-tickets` for substantial work after discussion. If unavailable, write a normal specification and measurable tasks; do not block a small fix on missing planning skills.
- `ponytail` for small practical changes, `typescript-best-practices` for TypeScript, and `diagnosing-bugs` for debugging.
- `implement` for agreed work, `backend-rules` / `frontend-rules` for domain boundaries, and `swarm` for independent tasks when compatible delegation tools exist.
- `better-accessibility`, `better-layout`, `better-typography`, `better-ui`, and `impeccable` for interface work.
- `ponytail-review`, `vibe-security`, and `unslop` for pre-PR bloat cleanup, security checks, and prose/UI anti-slop; `pr` for PR descriptions.
- `reflect`, `correct`, and `recall` for turning recurring mistakes into structural checks first and concise rules last.

When asked to initialize Anth, use the available `anth` startup skill or read the checkout references below. Read Anth's README, understand the active project, learn the workflow, then check relevant skill readiness. Check the active catalog before claiming a skill is installed. Use recorded sources and companion requirements to help restore missing skills when setup is requested. A name or link does not install a skill. Plain startup ends with a readiness summary; implementation and installation need authorization in the user's request. Continue already authorized work without asking for that authorization again.
