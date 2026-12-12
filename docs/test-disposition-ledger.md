# Test disposition ledger

Standing record of test dispositions (Keep, Merge, Rewrite, Move, Retire). Append a row when a wave lands. Before re-adding a case that was Retired, grep this file.

`id` format: `YYYYMMDD-<short-slug>-<n>` (example: `20261212-ui-banner-1`). Each `id` is unique in this ledger. Quarantine markers and hard-delete PRs cite the same `id`. For Retire, `survivor_or_target` is the Keep survivor, or `none` plus why when the feature is gone.

`status` enum: `proposed | quarantined | retired | done`.

- `proposed`: recorded, not applied yet (typical for a Retire waiting on quarantine).
- `quarantined`: Retire is skipped in place, or moved to `*.quarantine.test.*`, and not hard-deleted yet.
- `retired`: hard-deleted after a green cycle.
- `done`: Merge, Rewrite, or Move is finished.

No rows yet.

```text
| id | date | pr | path | case | disposition | survivor_or_target | status | notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
```
