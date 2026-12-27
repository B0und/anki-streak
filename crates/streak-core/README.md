# streak-core

`calculate_study(&str) -> Result<String, String>` accepts a JSON request and
returns compact JSON. The caller supplies the clock (Unix milliseconds, zone,
offset in milliseconds and zone change counter), settings and observations.

- `refresh` compares the start and end of a read. Pass completed days newest
  first, extending through the first gap, or the previous saved snapshot.
  Saved history normally expires at the next local hour. An adapter that
  verifies the same collection is unchanged can set `history.unchanged`
  with `history.saved` to reuse completed days within the same study day.
  This does not extend the lifetime of current counts or event snapshots.
- `progress` computes quests, awards and milestone progress from activity and
  preferences without issuing rewards or fetching history.
- `fallback` retains a valid streak on failure. Event reads may reuse a current
  snapshot when the exclusions still match.

Persist `policy.snapshot` unchanged. The displayed heatmap omits older days
needed for long streaks. Apply `policy.reward` only after accepting the read.
A loading plan requests fresh observations or live history.

Only the Android adapter uses [streak-native](../streak-native). The Linux GTK
host links [streak-core](src/lib.rs) directly.
[policy.json](policy.json) supplies shared constants at build time.
For direct protocol inspection run
`cargo run --locked -p streak-core --example study_cli < request.json`.
