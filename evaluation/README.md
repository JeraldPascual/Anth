# Evaluation artifacts

This directory holds Anth's model-free evaluation runner, sanitized historical evidence records, and generated outputs. See [docs/evaluation.md](../docs/evaluation.md) for metric definitions, limitations, and methodology.

## Scripts

| File | Purpose |
| --- | --- |
| [evaluate.mjs](evaluate.mjs) | Runs reproducible model-free fixture scenarios, checks/regenerates generated artifacts from `observed.json`, and supports an explicit opt-in `--live` comparison |
| [scenarios.mjs](scenarios.mjs) | Defines the 10 disposable fixture scenarios and scripted baseline/Anth evaluation arms |

## Evidence and baseline records

| File | Purpose |
| --- | --- |
| [observed.json](observed.json) | Sanitized scalar projections of the six recorded historical live comparison rows (`search`, `pagination`, `web-filter`) |
| [hardening.json](hardening.json) | Release-hardening test/evaluation receipt and SHA-256 hashes of the 13 tested runtime and test files |
| [handoff.json](handoff.json) | Dated pre-AGY handoff inventory of the 50 incoming public files and their SHA-256 hashes |

## Generated outputs (from `observed.json`)

| File | Purpose |
| --- | --- |
| [results.csv](results.csv) | Trial-level CSV projection (blank fields indicate unavailable measurements, not zero) |
| [metrics.json](metrics.json) | Weighted aggregate metrics and coverage counts derived from `observed.json` |
| [summary.md](summary.md) | Human-readable summary table of recorded live comparison rows |
| [elapsed.svg](elapsed.svg) | Bar chart of recorded live elapsed times |

## Commands

```bash
bun evaluation/evaluate.mjs --render-observed --check
bun evaluation/evaluate.mjs --fixtures --repeat 2
```

- `--render-observed --check` is read-only and verifies that the four generated outputs still match `observed.json`.
- `--fixtures --repeat 2` creates fresh disposable Git repositories under `.local/` (never mutating existing output) and runs no model calls.
