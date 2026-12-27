# Evaluation results

Generated from the adjacent JSON data. Blank CSV fields and unavailable values mean unmeasured, not zero.

| Scenario | Arm | Evidence | Verified / approved | Elapsed ms | Observed tokens | Outcome |
| --- | --- | --- | --- | --- | --- | --- |
| search | direct | live | 1 / 1 | 19068 | 7763 | responded |
| search | anth | live | 1 / 1 | 23992 | 8035 | needs_review |
| pagination | anth | live | 1 / 1 | 26839 | 25580 | needs_review |
| pagination | direct | live | 1 / 1 | 22024 | 9882 | responded |
| web-filter | direct | live | 1 / 1 | 23680 | 8194 | responded |
| web-filter | anth | live | 1 / 1 | 50726 | 34343 | needs_review |

Fixture timing measures scripted controller tests, not model performance. Live samples are small, observational and confounded; direct AGY was faster in the recorded pairs. See [methodology](../docs/evaluation.md).
