# Restore external skills on another Windows laptop

Use this checklist after cloning Anth or when startup identifies missing skills. External skills are restored separately from Anth's own files. You can follow the steps yourself or ask the agent to perform the relevant setup. The Bun CLI copies Anth's preferences and startup skill only; it does not download external skills. The startup instructions guide an agent through external setup when requested.

## Prepare the laptop

1. Install and sign in to the intended VS Code agent separately.
2. Run Anth's diagnostics and inspect the current agent's supported customization locations.
3. Preview and install Anth's preferences and startup skill. No package installation is needed.

```bash
bun anth.mjs doctor
bun anth.mjs install --dry-run
bun anth.mjs install
```

The diagnostics report basic environment and file presence. They do not prove that skills are loaded or that optional CLIs work. An extension can work without its corresponding CLI. Before restoring an apparently missing AGY skill, inspect `agy plugin list --json` and the skill picker. Enabled plugin entries with `disable-model-invocation: true` can be absent from the automatic model catalog. Keep their explicit namespaced invocation separate from automatic availability; do not duplicate them or change publisher flags merely to expose them automatically.

This is a user-level setup per laptop. Do not repeat it in every project. Open the target project and invoke Anth for a readiness check. To authorize external setup too, ask it to install the missing skills needed for that project. Source and version uncertainties still need resolution before installation; that request does not authorize unrelated tools, extensions, or whole collections.

## Obtain the chosen sources

1. Open [the selected skill and source records](skills.md).
2. Use the current restoration-reference table's immutable links to obtain chosen source directories in a separate local review directory, outside Anth. Inspect the snapshot's README and license. Historical entry-file comparisons are narrower evidence.
3. Choose the product-specific reference deliberately. AGY and the inspected VS Code bundle have different `to-tickets` contents. The documented normalized matches ignore only a leading UTF-8 byte-order mark and CRLF versus LF for comparison; they are not exact byte copies or proof of installation history. Preserve upstream files as supplied rather than rewriting working instructions to force a match. For unresolved companion files, preserve the working old copy and keep exact restoration unverified. Choosing a differing reference is an upgrade or replacement.
4. Review scripts, hooks, dependencies, and network access before using a publisher's installer. Anth's selected scope does not require enabling an entire plugin's hooks, model configuration, telemetry, or history features.

A publisher's instructions can target its latest release or another product. Keep the snapshot's own instructions with the snapshot. Do not run a latest-version installer and label the result as a pinned restore. Some plugin managers update automatically. If you use one without a verified version lock, record that the installation can drift from Anth's reference.

## Restore selected skill directories

1. Choose one provider for each selected skill name. Resolve duplicates across local folders and plugins first.
2. Preserve the skill's full directory, including referenced assets. Resolve the companion requirements in the source record. Keep platform mapping paths intact.
3. Check for existing files before copying anything. If a destination exists, compare it and reconcile manually. These external files are not covered by Anth's managed-file backup or conflict checks.
4. Use the product's supported customization UI or a verified user skill location. Confirm that its instruction format and required tools are supported.

| Agent | Verified user skill destination | Check after restoring |
| --- | --- | --- |
| Codex, default native discovery | `~/.agents/skills/<skill-name>/` | Open a fresh conversation and verify the skill appears. Check plugin duplicates and built-in host differences. |
| Native Copilot in the inspected VS Code build | `~/.copilot/skills/<skill-name>/` | Select the intended agent in the customizations UI and verify discovery. |
| AGY CLI / current documented Antigravity customization system | `~/.gemini/config/skills/<skill-name>/`, or lower-priority shared `~/.agents/skills/<skill-name>/` | Use `/skills`, then `/skills reload` or a fresh session. Inspect source/name collisions. Anth reuses shared `.agents` for startup. Anth startup passed in the installed CLI and an owner-exercised fresh Antigravity extension chat. Restored external-skill activation and a clean profile still need separate verification. |

These are user-level destinations. New projects use their own technical instructions. Do not copy personal skills or preferences into each project by default. Profiles, discovery settings, and future versions can change what an agent loads. See [the compatibility report](compatibility.md).

The content audit resolves references for all nine formerly unresolved selected directories, including full `grilling`, `tdd` and `code-review` companions where checked. It does not prove a clean-device restoration. Pstack's `poteto-mode` contents were later reconstructed as an explicitly documented 41-file composite from two pins. That resolves file provenance, not runtime/tool compatibility or all external relative dependencies. Do not label it a single publisher release or silently replace a working provider. Native AGY read-only swarm or ordinary serial work remain separate fallbacks.

### What the temporary rehearsal verified

On native Windows, a fresh temporary home with spaces received Anth's five managed files and 15 selected external skills with four identified companions. All 57 external files were retrieved from immutable references and checked against their upstream Git blob hashes before copying. The four companions were `tdd`, `code-review`, `principle-type-system-discipline`, and `principle-boundary-discipline`. `deslop` and the full Pstack swarm workflow were excluded.

The rehearsal found no duplicate declared names. Copying over an existing skill was refused without changing the destination; a repeat Anth update changed nothing; Anth uninstall removed its own files while preserving external skills and unrelated instructions. A fresh home kept the safer execution default. Real user configuration and policy were unchanged, no credentials were copied, and no third-party scripts or model calls ran. Downloaded temporary copies were removed afterward.

This was a filesystem rehearsal, not an authenticated clean agent profile or second laptop. The installed AGY help exposes session-only settings but no verified alternate-home flag for this test; no guessed environment override or copied login store was used to manufacture activation evidence. Run the native discovery and invocation checks below after an actual device/profile setup. The public Bun installer still installs only Anth files; this rehearsal adds no automatic external-skill downloader.

A follow-up file-only reconstruction verified the 41-file Pstack companion composite described in the source records. Downloaded bytes matched each declared Git blob; normalized contents matched the installed directory. Temporary copies were removed, no scripts ran, and the working provider was not changed. This supplements the earlier 57-file rehearsal without claiming the entire swarm workflow is activated or tested.

## Check the restored workflow

1. Open a fresh conversation in the intended product. Select the `anth` skill, or direct the agent to read the Anth README.
2. Confirm the chosen skills appear without duplicate names. Invocation syntax can differ between products.
3. Try a small request that exercises the workflow. For example, ask `bro` to explain a change, or ask `grill-me` to interview you about a small design.
4. For `implement`, confirm that its review and test companions are available. For `swarm`, confirm compatible delegation tools before using it on project work.
5. Record the checked source revision, product version, date, and result. Keep personal paths and project examples in private local notes, not public Anth documentation.

The source records contain file-identity and metadata checks. The owner reported successful native read-only AGY goal/swarm smoke tests; those do not validate restored third-party skills. Fresh native AGY Anth readiness and a read-only namespaced `pstack:bro` request passed. A later current-profile local exercise passed namespaced Pocock spec, tickets, implementation and PR-draft requests, with independent frozen-test and scope checks. It did not instrument exact-body/companion loading or validate a clean profile. See [release evidence](progress.md#local-external-workflow-and-live-follow-up).

## Refresh later

1. Review upstream changes since the recorded revision.
2. Recheck companion files and product requirements.
3. Test the candidate version in a separate review location or supported isolated profile.
4. Back up the external installation before deliberately replacing it. Use the publisher's documented rollback steps where applicable.
5. Update the source record with the new immutable revision and actual checks performed.

Running `bun anth.mjs update` updates Anth-managed files only. Running `bun anth.mjs uninstall` removes Anth-managed files only. Neither command changes these external skill installations.
