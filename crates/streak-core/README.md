# streak-core

Pure Rust port of `src/study.ts` for the study read, refresh, and fallback
decisions. It has no platform imports and uses only the clock embedded in each
request. Constants mirror `src/studyPolicy.ts` and the defaults in `src/study.ts`
until shared configuration is wired in.

## API

```rust
pub fn calculate_study(input: &str) -> Result<String, String>
```

`input` is the request JSON. On success the result is the compact JSON string
matching `JSON.stringify(calculateStudy(...))` from the TypeScript
implementation. Invalid JSON or invalid request shapes return `Err`.

## Stdin CLI example

The example reads one JSON request from stdin and writes the result JSON to
stdout (or the error to stderr, exit code 1):

```sh
cargo run --offline --manifest-path crates/streak-core/Cargo.toml \
  --example study_cli < request.json
```

Keep `crates/streak-core` standalone; build it with `--offline` when the
dependency cache already has `serde` and `serde_json`.
