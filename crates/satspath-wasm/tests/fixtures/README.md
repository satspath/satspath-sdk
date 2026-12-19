# Test Fixtures

These golden vectors and fixtures are copied verbatim for standalone SDK/WASM tests from `satspath/satspath` commit `2141ec422bf96f0c8193c5b209885c6ef015d819`:

- `bip353-dnssec.json` — from `crates/satspath-conformance/vectors/bip353-dnssec.json`
- `sdk-signed-lightning.json` — from `crates/satspath-conformance/vectors/sdk-signed-lightning.json`
- `sdk-signed-onchain.json` — from `crates/satspath-conformance/vectors/sdk-signed-onchain.json`
- `v1.json` — from `crates/satspath-conformance/vectors/v1.json`
- `wallet_delivery.rs` — from `crates/satspath-conformance/vectors/wallet_delivery.rs` (only the `bolt12-cln-regtest.json` `include_str!` path is updated to this directory)
- `bolt12-cln-regtest.json` — from `crates/satspath-core/tests/fixtures/bolt12-cln-regtest.json`

`satspath/satspath` remains the canonical source for protocol conformance vectors.
