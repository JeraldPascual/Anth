# Evaluation and measurement

There are two evidence populations: deterministic fixtures test controller behavior; recorded live AGY runs test scoped integrations and outcomes. Never pool fixture speed or synthetic tokens with model performance. The current six live rows represent three distinct task pairs, one observation per arm per task, not a statistically useful repeated workload sample.

## Reproduce without model quota

From the Anth checkout:

```bash
bun test ./tests/evaluation.test.mjs --timeout 30000
bun evaluation/evaluate.mjs --fixtures
bun evaluation/evaluate.mjs --fixtures --repeat 2 --output "../Anth evaluation with spaces"
bun evaluation/evaluate.mjs --render-observed --check
```

Fixture output must be a new directory; existing output is refused. The default uses ignored `.local/evaluation-<timestamp>/`. Each arm gets a separate Git repository and identical initial file hashes, verifier, task criteria and branch. Fixtures have no commits; starting/ending commits are explicitly null. They use Bun and Git only, no network, native agents or credentials. Failed verification is an expected outcome in failure scenarios; `expectationsMet` records whether the driver observed the intended behavior, not whether implementation succeeded.

The runner covers a tiny CSS change (no visual-quality claim), small module bug, multi-file implementation, failed verification then correction, permanent failure, explicit false completion, cancellation/resume, a new-process status read, dependent/independent task isolation and an out-of-scope edit. The fresh-process fixture proves saved state can be read; it does not prove a model reconstructs context. Owner-observed editor readiness/continuity and separate live recovery are recorded in [progress](progress.md). Parallel implementation is explicitly unavailable, not a zero-speedup trial.

Direct fixture execution is a scripted baseline with the same verifier and two-attempt maximum. It is not vanilla AGY. The live baseline below invokes AGY directly. Task framing differs because Anth adds its controller context. Both load the same personal instructions, so this compares controller wrapping, not a completely unconfigured agent against Anth.

## Optional new live comparison

```bash
bun evaluation/evaluate.mjs --live --approve-live --model YOUR_AVAILABLE_MODEL
```

This is an explicit quota-spending command, not part of tests or install. It creates disposable repositories, compares two trivial tasks across both arms, limits execution to four calls total, one attempt per arm and 90 seconds per call, and honors the saved execution/elevation policy. No substantial quota experiment was run in this phase. The live runner path is implemented but not live-validated; failures, missing usage, permission denials and model availability must be reported as observed. There is no cost guarantee or containment. Fixture and live output are separated by `evidenceKind`.

Use a new output directory, the same installed model/version and permission choice, a quiet machine, alternate arm order in separate trials, and retain all outcomes. Provider and cache variability remain uncontrolled. Do not rerun until a desired result appears or silently drop unsuccessful runs.

## Recorded live comparison

The sanitized source is [observed.json](../evaluation/observed.json). Regenerate [CSV](../evaluation/results.csv), [metrics](../evaluation/metrics.json), [summary](../evaluation/summary.md) and the SVG with:

```bash
bun evaluation/evaluate.mjs --render-observed
```

![Recorded elapsed times](../evaluation/elapsed.svg)

Both arms independently passed all three small tasks on the first attempt. Direct AGY elapsed times were 23,680 / 19,068 / 22,024 ms for web-filter / search / pagination; Anth recorded 50,726 / 23,992 / 26,839 ms. Anth was slower in all three pairs. Observed `total_tokens` also increased in each Anth arm. These are response fields, not billing totals, and cache-related fields can overlap. No correctness superiority, general cost benefit or statistical significance is established.

The first web pair overlapped other local tests and direct execution ran later with warmer caches. The later pairs alternated arm order but remained only two small utility tasks. Initial commit and seeded file hashes matched within those pairs; branch names differed. The historical web starting-file digest was not retained in the sanitized receipt and is null. Neither recovery nor correction was exercised in these pairs. Missing historical breakdowns and completion claims stay null.

Each row carries a source alias, receipt SHA-256 and JSON pointer. Those identify the owner's original local receipt, whose paths/source remain private. This makes the projection traceable locally; hashes alone do not permit public independent auditing of withheld originals. Reproduction generates new evidence rather than reproducing historical model outputs. [Case study](case-study.md) preserves important unsuccessful review evidence separately.

## Metric contracts

All ratios aggregate numerators and denominators over rows where both are finite nonnegative measurements. Zero denominator or no eligible rows yields null, displayed as unavailable. `measuredTrials` and `excludedTrials` expose coverage. Do not average per-row percentages. Comparisons separate `evidenceKind/arm`.

| Metric | Numerator / denominator | Measurement and limitation |
| --- | --- | --- |
| Verified completion | Current verified tasks / approved tasks | Frozen required checks; stale source makes current completion unavailable. Human acceptance is separate. |
| First-pass verification | Tasks verified on attempt one / attempted tasks | Complete journal or explicitly recorded trial; no claims for legacy missing attempts. |
| False completion | Explicit completion claims rejected by checks / explicit completion claims | Deterministic claim injection only currently; native response text is discarded, so native semantic claims are unavailable. |
| Regression | Failed required reruns of previously verified checks / eligible required reruns | Check executions, not unique bugs. Optional failures do not count. |
| Correction success | Tasks that entered correcting and later verified / tasks entering correcting | Within a run, not archive-wide; incomplete journals unavailable. |
| Interventions per task | Observed execution interventions / approved tasks | Excludes initial approval and final acceptance. Ordinary journal does not measure intervention absence. |
| Intervention-free completion | Verified tasks completed without intervention / approved tasks | Requires explicit observation; unknown is not zero interventions. |
| Recovery success | Resume episodes ending needs_review / observed resume episodes | Complete recorded episodes only; unresolved episodes unavailable. Not disaster recovery across devices. |
| Time per verified task | Run elapsed ms / current verified tasks | Wall time; includes verification, persistence and idle interruption time. |
| Tokens per verified task | Observed total_tokens / current verified tasks | Every invocation must supply valid totals; no summing overlapping usage fields or billing inference. |
| Harness execution overhead | Sum of elapsed minus recorded agent duration / measured Anth runs | Includes verification, persistence, startup and idle time; not causal Anth-minus-direct performance overhead. Missing invocation timing means unavailable. |
| Parallel speedup | Comparable serial elapsed / parallel elapsed | Unavailable: Anth parallel writers not supported or measured. |
| Context reconstruction | Successful specified reconstruction probes / attempted probes | Fixture is new-process metadata access only; model/editor probes are separate observations. |
| Scope violation | Detected violating invocations / invocations | Controller stops at first scope blocker; historical projection records explicit scope observations. No OS containment claim. |

The current controller stops after a scope violation, so its journal's unique violating task count equals detected violating invocations. Unobserved accesses outside the fingerprinted project are not counted. Metrics are evidence summaries, not security assurances.

## Reports and privacy

```bash
bun anth.mjs report --project "../my project" --format json
bun anth.mjs report --project "../my project" --format markdown
bun anth.mjs report --project "../my project" --format csv
```

JSON contains the projected event timeline and metrics. CSV exports event timeline rows; benchmark CSV has one trial per row. Markdown includes coverage and unavailable metrics. Unformatted `report` retains the existing status JSON interface. Export commands do not execute checks, resume, accept or change files.

Events include IDs, sequence, event type, timestamp and a field allowlist of status/model/provider/commit/fingerprint/duration/check/usage/policy metadata. Commands are basename plus command-contract hash and argument count; arguments, raw check output, prompts, tool content and conversation IDs are excluded. Result timestamps represent batch completion. Journal errors do not discard authoritative state. Review even metadata before sharing: task IDs, model names and hashes may identify work. Authoritative private run state retains richer diagnostics and is not a public export format.

## Validation boundary

Tests cover weighted/missing metrics, escaping, live-only charts, correction timelines, read-only report integrity, legacy missing journals, corruption and resume. Existing process, installer and controller tests remain required. Full new-device restoration, remote Windows CI, automatic skill dependencies, exhaustive accessibility and parallel implementation remain unverified or unsupported as described in [contract reconciliation](target-state.md).

The subsequent [release-hardening regressions](release-hardening.md) add HEAD/index drift, exact persisted proof coverage and verifier/controller ownership checks. Sanitized [hardening evidence](../evaluation/hardening.json) binds final native test/evaluation receipts to source hashes. The model-free suite is rerun against those guards; the six historical live rows retain their original timings and are not retroactively labeled tests of the new code. No new comparative performance result is inferred from regression timing.
