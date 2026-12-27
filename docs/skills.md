# Selected external skills

Anth records how to restore selected third-party skills. Their contents remain outside this repository. The Bun installer manages personal preferences and Anth's own startup skill. Startup checks the active catalog for relevant skills and companions, reports readiness, and guides missing-skill setup when requested. Plain invocation performs no downloads or project implementation.

Snapshot comparisons date from 2026-12-21; targeted AGY provider metadata was checked again on 2026-12-27. Selection reflects the owner's stated preferences. No session contents, project details, or logs are stored here.

## Selected collection

| Skill | Purpose | Source record | Comparison evidence |
| --- | --- | --- | --- |
| `bro` | Explain in plain language | Pstack | Current AGY directory matches curated pin after text-format normalization |
| `grill-me` | Request a design interview | Matt Pocock | Full directory matches Pocock baseline after normalization |
| `grilling` | Interview workflow required by `grill-me` | Matt Pocock | Full directory matches Pocock baseline after normalization |
| `to-spec` | Turn agreed requirements into a specification | Matt Pocock | Full directory matches Pocock baseline after normalization |
| `to-tickets` | Decompose an agreed specification | Matt Pocock | Full directories match separate AGY and VS Code pins after normalization |
| `ponytail` | Keep coding changes small and practical | Ponytail | Full directory matches Ponytail baseline after normalization |
| `ponytail-review` | Review a change | Ponytail | Full directory matches separate review pin after normalization |
| `typescript-best-practices` | TypeScript guidance | Pstack | Current AGY directory matches curated pin after normalization |
| `diagnosing-bugs` | Investigate bugs | Matt Pocock | Full directory matches Pocock baseline after normalization |
| `better-accessibility` | Accessibility work | Jakub Krehel | Current shared full directory is byte-exact at the pinned UI snapshot |
| `better-layout` | Layout work | Jakub Krehel | Current shared full directory is byte-exact at the pinned UI snapshot |
| `better-typography` | Typography work | Jakub Krehel | Current shared full directory is byte-exact at the pinned UI snapshot |
| `better-ui` | UI details | Jakub Krehel | Current shared full directory is byte-exact at the pinned UI snapshot |
| `pr` | Write a PR description | Matt Pocock | Full directory matches Pocock baseline after normalization |
| `deslop` | Clean up generated code | Pstack | Historical entry-file exact match; absent from current direct AGY provider |
| `implement` | Implement agreed work | Matt Pocock | Full directory and test/review companions match Pocock baseline after normalization |
| `swarm` | Coordinate parallel workers when supported | Pstack | Current AGY directory matches curated pin; companion reconstructed as an explicit composite, runtime compatibility remains unverified |

Names are identifiers, not portable slash-command promises. Invocation syntax, available tools, and permissions depend on the selected agent. `pr` does not itself create or merge a pull request. `swarm` requires an agent with compatible delegation tools. Recording a skill does not enable those capabilities.

## Source records

### Current restoration references

The 2026-12-27 audit compared installed file names and Git blob hashes with pinned upstream trees. For the text-format comparisons below, it removed a leading UTF-8 byte-order mark and converted CRLF line endings to LF in memory only. It did not trim other whitespace, change instructions, or write installed files. Raw bytes differ; normalized content matches. This verifies a content-equivalent restoration reference, not the original installer history or a unique originating commit.

| Reference | Immutable source | Selected scope and observed provider |
| --- | --- | --- |
| Pocock baseline, release v1.3.2 | [`d1478fcb140db0b93c0c8df17bcfd311844749d0`](https://github.com/mattpocock/skills/tree/d1478fcb140db0b93c0c8df17bcfd311844749d0) | `skills/productivity/{grill-me,grilling}` and `skills/engineering/{to-spec,diagnosing-bugs,pr,implement}`: six complete directories match both AGY and the inspected VS Code synced bundle. AGY `tdd` and `code-review` companions also match their complete directories. |
| AGY To Tickets | [`255351f0a1d3a3a1b6fcf87200c1110f5e8c5777`](https://github.com/mattpocock/skills/tree/255351f0a1d3a3a1b6fcf87200c1110f5e8c5777/skills/engineering/to-tickets) | Entire `skills/engineering/to-tickets` directory matches the AGY provider. Its content differs from the inspected VS Code copy. |
| VS Code To Tickets | [`70c7fbbbe3a8cdf2cc193aa29f0a1b3a0f852c2d`](https://github.com/mattpocock/skills/tree/70c7fbbbe3a8cdf2cc193aa29f0a1b3a0f852c2d/skills/engineering/to-tickets) | Entire `skills/engineering/to-tickets` directory matches the inspected synced bundle; choose deliberately rather than silently aligning the two products. |
| Ponytail baseline, release v5.4.0 | [`4b36f09c2754e7663f93afe1ee8b79b684e59356`](https://github.com/DietrichGebert/ponytail/tree/4b36f09c2754e7663f93afe1ee8b79b684e59356/skills/ponytail) | Entire `skills/ponytail` directory matches shared `.agents` and AGY personal copies. |
| Ponytail Review | [`2a1fe842d078cf66ec7f3e6096a8ca4279c2cad7`](https://github.com/DietrichGebert/ponytail/tree/2a1fe842d078cf66ec7f3e6096a8ca4279c2cad7/skills/ponytail-review) | Entire `skills/ponytail-review` directory matches shared `.agents` and AGY personal copies. It differs from the baseline release above. |
| Curated AGY Pstack | [`3f7f415a493a0d5d42c8a178469f0146e8e7f6a1`](https://github.com/cursor/plugins/tree/3f7f415a493a0d5d42c8a178469f0146e8e7f6a1/pstack) | Entire `pstack/skills/{bro,swarm,typescript-best-practices,unslop}` directories match the direct AGY provider. `unslop` remains an observation, not a substitute for selected `deslop`. |
| Selected UI skills | [`2c72762dbc0c87b787ee4ec3e8c9de2579e57c5a`](https://github.com/jakubkrehel/skills/tree/2c72762dbc0c87b787ee4ec3e8c9de2579e57c5a/skills) | Full shared directories for `better-accessibility`, `better-layout`, `better-typography` and `better-ui` match byte-for-byte: 9, 5, 9 and 5 files respectively. This strengthens the earlier entry-only comparison. |

All nine formerly unresolved selected skill directories now have content-equivalent pinned references for their inspected providers. This does not validate invocation, permissions, the whole plugin, all transitive dependencies, or another device. The native AGY Pstack manifest identifies `cursor/plugins`, distinct from the historical Pstack source below.

Pstack's installed `poteto-mode` companion is a verified composite: 40 files match the curated pin above, and only `playbooks/eval.md` matches [`2f87c854fe3e2fcda44ca86b46ede35aad3c46b7`](https://github.com/cursor/plugins/tree/2f87c854fe3e2fcda44ca86b46ede35aad3c46b7/pstack/skills/poteto-mode). A separate temporary reconstruction retrieved and hash-checked all 41 files and matched the installed directory after text-format normalization. Neither commit alone reproduces it; this is an explicit as-installed content reference, not one publisher release or approval to upgrade/mix versions automatically. Scripts were not executed and installed files were untouched. Runtime compatibility, external relative dependencies and every Pstack workflow remain unverified. Native AGY read-only swarm and ordinary serial work are separate fallbacks.

### Historical entry-file references

The snapshots below preserve the earlier comparison record. Installed entry files were compared with Git blob identifiers without copying skill bodies into Anth. Historical exact matches cover only selected `SKILL.md` files, not full collections or present effective loading. Later content-equivalent references above supersede the earlier unresolved classifications for the inspected providers.

| Source | Checked immutable snapshot | Skill directory at that snapshot | Status |
| --- | --- | --- | --- |
| [Pstack](https://github.com/michael-denyer/pstack-claude) | [`ef14a979d2c0769e98d11ec2d45ac0a41ceaea6c`](https://github.com/michael-denyer/pstack-claude/tree/ef14a979d2c0769e98d11ec2d45ac0a41ceaea6c) | `plugins/pstack/skills/` | Entry files match for `bro`, `deslop`, `swarm`, and `typescript-best-practices`. Installed plugin manifest also identifies this repository and version `1.0.0`. That version alone does not identify a unique source revision. |
| [Jakub Krehel](https://github.com/jakubkrehel/skills) | [`2c72762dbc0c87b787ee4ec3e8c9de2579e57c5a`](https://github.com/jakubkrehel/skills/tree/2c72762dbc0c87b787ee4ec3e8c9de2579e57c5a) | `skills/` | Entry files match for the four selected `better-*` skills. |
| [Ponytail](https://github.com/DietrichGebert/ponytail) | [`c01848810e995f356b91dfcf5d1d24fa8c5dda67`](https://github.com/DietrichGebert/ponytail/tree/c01848810e995f356b91dfcf5d1d24fa8c5dda67) | `skills/` | Both selected entry files differed at this historical comparison snapshot. Use the later full-directory references above. |
| [Matt Pocock](https://github.com/mattpocock/skills) | [`6634aff3416b6cd9cc6ac825ab68349096ff35eb`](https://github.com/mattpocock/skills/tree/6634aff3416b6cd9cc6ac825ab68349096ff35eb) | `skills/engineering/` and `skills/productivity/` | Five selected entry files differed in the historical comparison. Use the later provider-specific full-directory references above. |

The local synced customization bundle is not an upstream source archive. It contains overlapping skill names from multiple collections. Its generated directory identifier is not treated as a publisher's Git commit. A matching name does not prove matching contents.

## Current AGY provider observations

The selected set contains 17 names. Eight historical entry files matched earlier snapshots; the nine formerly unresolved directories now have the content-equivalent references above. Publisher revision labels, file identity and effective loading remain separate evidence.

| Observed personal provider | Manifest version | Relevant direct entries |
| --- | --- | --- |
| `~/.gemini/config/plugins/pstack` | 0.15.49 | `bro`, `swarm`, `tdd`, `typescript-best-practices`, `unslop` |
| `~/.gemini/config/plugins/pocock` | 1.3.2 | `grill-me`, `grilling`, `to-spec`, `to-tickets`, `diagnosing-bugs`, `implement`, `pr`, `tdd`, `code-review` |

`agy plugin list --json` reports both providers enabled at these versions. Versions are not immutable source revisions. `deslop` was not found among these direct entries; its earlier snapshot match does not establish AGY availability. Current Pstack `unslop` edits writing and is not assumed equivalent to the selected generated-code cleanup workflow. Six selected `ponytail`/`better-*` entry files exist under both `~/.agents/skills` and `~/.gemini/config/skills` and match byte-for-byte. Duplicate providers were left untouched.

AGY documents plugin skills as `<plugin>:<skill>`. Native `/grill-me` and `/swarm` can coexist with similarly named plugin skills. Use `/skills` and the actual picker to establish provider, dependencies, and invocation. Higher-priority CLI skill directories can shadow shared skills. Native planning and ordinary specification/review are fallbacks; do not guess which provider ran.

The observed plugin entries `pstack:bro`, `pstack:typescript-best-practices`, `pstack:swarm`, `pocock:grill-me`, `pocock:to-spec`, `pocock:to-tickets`, and `pocock:implement` have `disable-model-invocation: true`. `pocock:grilling` and `pocock:pr` do not. This is publisher metadata consistent with explicit user invocation being separate from automatic selection; the checked Google skills page does not document that flag's exact semantics. Absence from the model's automatic catalog alone must not trigger reinstallation.

A fresh `/pstack:bro` read-only request returned a relevant plain-English explanation successfully in 12.357 seconds and preserved the project's source/branch. This verifies a successful namespaced request, not instrumented proof of the exact skill body or every companion. A later scoped local-file exercise invoked `/pocock:to-spec`, `/pocock:to-tickets`, `/pocock:implement` and `/pocock:pr` successfully. It produced the approved spec, one ticket, a passing implementation and a local PR draft without commits or external tracker writes. Independent review caught an incorrect baseline claim in the draft; drafting success alone is not factual verification. Exact-body activation and every companion remain uninstrumented. Existing providers and publisher flags were preserved, and nothing was downloaded. See [the workflow evidence](progress.md#local-external-workflow-and-live-follow-up). Anth startup distinguishes enabled provider metadata, explicit invocation and automatic availability. Elevated execution uses the owner's persistent local opt-in.

Sources: [AGY customization discovery](https://antigravity.google/docs/customization-discovery/) documents namespaces and discovery; [AGY skills](https://antigravity.google/docs/skills/) documents supported skill use. Enabled versions and frontmatter above are local observations, not additional Google guarantees.

A later supervised, read-only `/pocock:grill-me` check observed a completed native `read_file` call targeting the installed `grilling` companion and a first interview round containing four questions. Source and branch were unchanged. This verifies the companion read and interview start, not a completed multi-round interview or owner decisions.

A separate namespaced TypeScript review request returned an empty findings array but emitted no observable source or principle-companion reads. Source and run/verification records were unchanged. That response receives no independent-review or companion-activation credit; it does not establish that the files are absent either. Preserve the verified source records, explicitly load relevant guidance when needed, and use ordinary project checks/review as the documented fallback. Do not reinstall providers or claim a skill was applied solely because the response succeeded.

One bounded follow-up used explicit installed paths rather than relying on slash-command dependency loading. Native completed reads were observed for `typescript-best-practices`, `principle-type-system-discipline` and `principle-boundary-discipline`; the request returned a structured empty findings array and preserved source and verification/run bytes. This verifies explicit loading of those three files in the tested AGY profile. Automatic dependency loading, every recommendation's application and cross-product compatibility remain unproven. The earlier no-read result is retained rather than relabeled as successful activation.

## Companion requirements

These requirements were observed in installed files. They are not a complete dependency audit of every source revision.

| Selected skill | Companion requirement |
| --- | --- |
| `grill-me` | `grilling` |
| `implement` | Calls `tdd` where possible and `code-review` after implementation. Include or explicitly resolve both before expecting the full workflow. |
| `swarm` | Pstack's sibling `poteto-mode` platform references and model-selection rules. Do not copy its entry file alone. Confirm the selected agent supports its delegation tools. |
| `typescript-best-practices` | Current AGY variant: its `references/patterns.md`, plus `principle-type-system-discipline` and `principle-boundary-discipline`. Both complete principle directories match the curated Pstack pin after text-format normalization. Check other provider variants separately. |
| Other selections | Preserve each selected skill's whole directory. Check relative references and sibling dependencies at the recorded revision. |

The local `pr` file credits Humanlayer's `show-me` workflow. That credit is source attribution, not evidence of a required installed `show-me` skill.

A temporary restoration rehearsal fetched 57 files from the pinned sources and verified their raw Git blob hashes before copying. The scope was 15 selected skills and four identified companions (`tdd`, `code-review`, and the two TypeScript principle skills), excluding `deslop` and the unresolved full Pstack swarm workflow. No third-party code was executed, no plugin was enabled, and the temporary files were removed afterward. This verifies retrieval/copy integrity and Anth ownership separation, not an exhaustive transitive dependency audit or native discovery in a clean profile.

Pstack and the synced bundle overlap. Install one chosen provider per skill name in each agent's discovery scope. Do not restore the complete synced cache alongside the same upstream collections without resolving duplicates.

## Version policy

Start with recorded revisions when their identity and required files are verified. An unresolved installed revision stays unresolved until there is evidence. Installing a differing reference snapshot is a deliberate upgrade or replacement, not an exact restore.

Review updates manually. Record the source, immutable commit where available, check date, dependency changes, and validation performed. Update the status only after checking the actual files. Existing records establish file identity or source metadata; they do not claim a live agent test.

Keep optional collections separate from the selected list. Caveman, additional UI skills, specialist verification, and larger workflow collections are not selected for restoration by this checklist. Retain any companion files required by selected skills without treating every extra workflow as a personal default.

Follow [the restore checklist](restore-skills.md). For agent-specific locations and limits, see [compatibility evidence](compatibility.md).
