# SatsPath SDK

Standalone Rust, WebAssembly (`@satspath/wasm`), and Node.js SDKs extracted from [`satspath/satspath`](https://github.com/satspath/satspath) commit [`2141ec422bf96f0c8193c5b209885c6ef015d819`](https://github.com/satspath/satspath/commit/2141ec422bf96f0c8193c5b209885c6ef015d819).

Core protocol crates (`satspath-core`, `satspath-router`, `satspath-handoff`, `satspath-pqc`) remain in `satspath/satspath` and are consumed here as immutable Git dependencies pinned to that exact commit—no core code is duplicated and no sibling checkout is required.

> **Non-custodial boundary:** SatsPath SDKs resolve, verify, inspect, and prepare unsigned payment handoffs. Host wallets retain spending keys, user confirmation, signing, and broadcast.

## Repository layout

| Path | Description |
| --- | --- |
| [`crates/satspath-sdk`](crates/satspath-sdk/README.md) | Native Rust SDK (`satspath-sdk`) for DNSSEC resolution, handoff validation, and direct fee comparison |
| [`crates/satspath-wasm`](crates/satspath-wasm/README.md) | Browser/PWA WASM bindings packaged as `@satspath/wasm` (incl. `./bundler`, `./signed-profile`, `./signed-profile/bundler`, `./wallet`) |
| [`sdk/wallet-adapter`](sdk/wallet-adapter) | Read-only wallet adapter, Arkade/Blink readers, ownership challenge helpers, and fee/LNURL preview helpers (shipped as `@satspath/wasm/wallet`) |
| [`sdk/satspath-p2p`](sdk/satspath-p2p/README.md) | Experimental Node.js Hyperswarm P2P transport for public `SignedPaymentProfile` JSON |
| [`sdk/alias-claim`](sdk/alias-claim/README.md) | Server-side managed alias claim helpers (`./client`, `./hosted`, `./cloudflare`, `./sqlite`) |
| [`examples/wasm-vite`](examples/wasm-vite/README.md) | Vite + React example consuming `@satspath/wasm` from `pkg/release` |
| [`bin/test-wasm-package`](bin/test-wasm-package) | Clean-consumer Vite smoke script for packed `@satspath/wasm` tarballs |
| [`docs/`](docs/SDK_QUICKSTART.md) | SDK quickstart and supporting protocol/handoff guides, plus [`docs/tests/sdk-quickstart.test.mjs`](docs/tests/sdk-quickstart.test.mjs) |

Golden test vectors used by `satspath-wasm` tests live in [`crates/satspath-wasm/tests/fixtures`](crates/satspath-wasm/tests/fixtures/README.md).

## Install & build

### Native Rust (`satspath-sdk`)

```toml
[dependencies]
satspath-sdk = { git = "https://github.com/satspath/satspath-sdk.git", rev = "<commit-sha>" }
```

```bash
cargo check --workspace
cargo test -p satspath-sdk
cargo run -p satspath-sdk --example validate_handoff
```

### Browser WASM (`@satspath/wasm`)

Requires Node.js 22+, Rust with `wasm32-unknown-unknown`, `wasm-pack`, and Binaryen (`wasm-opt`).
`build-package.mjs` runs `wasm-pack` with `--locked` (ensure `Cargo.lock` exists first via `cargo generate-lockfile` if not yet committed):

```bash
rustup target add wasm32-unknown-unknown
node crates/satspath-wasm/scripts/build-package.mjs pkg/release
```

Wallets consume the local tarball produced by:

```bash
npm pack ./pkg/release
```

This preserves the package name `@satspath/wasm` and exports `.`, `./bundler`, `./signed-profile`, `./signed-profile/bundler`, and `./wallet`.

### Node.js packages

```bash
npm ci --prefix sdk/satspath-p2p
```

`sdk/wallet-adapter` and `sdk/alias-claim` have zero external npm dependencies (Node 22.13+ required for `sdk/alias-claim/sqlite.test.mjs`).

## Test

```bash
# Rust crates
cargo check --workspace
cargo check -p satspath-wasm --features signed-profile-handoff
cargo test -p satspath-sdk
cargo test -p satspath-wasm

# JavaScript & documentation tests (Node 22+)
npm test --prefix sdk/satspath-p2p
node --test sdk/wallet-adapter/*.test.mjs
node --test sdk/alias-claim/*.test.js
node --test sdk/alias-claim/sqlite.test.mjs
node --test docs/tests/*.test.mjs

# Packaged WASM verification (after building pkg/release)
wasm-pack test --node crates/satspath-wasm --test integration
wasm-pack test --node crates/satspath-wasm --lib
node crates/satspath-wasm/tests/wallet-adapter.mjs pkg/release
node crates/satspath-wasm/tests/typecheck-quickstart.mjs pkg/release
node crates/satspath-wasm/tests/browser-smoke.mjs pkg/release
node crates/satspath-wasm/tests/browser-smoke.mjs pkg/release/signed-profile --signed-profile-handoff
npm ci --prefix examples/wasm-vite && npm run build --prefix examples/wasm-vite
bash bin/test-wasm-package satspath-wasm-0.1.0.tgz
```

## Documentation

- [SDK Quickstart](docs/SDK_QUICKSTART.md)
- [BIP-353 DNS resolution](docs/bip353_dns_resolution.md)
- [Mainnet preflight](docs/mainnet_preflight.md)
- [PaymentIntent approval contract](docs/payment_intent.md)
- [Arkade ownership challenge](docs/arkade_challenge.md)
- [BOLT12 handling](docs/bolt12_handling.md)
- [Direct fee comparison](docs/direct_fee_comparison.md)
- [Daemon Hyperswarm bridge](docs/satspathd_hyperswarm.md)
- [Upstream repository & capability matrix](https://github.com/satspath/satspath/blob/2141ec422bf96f0c8193c5b209885c6ef015d819/docs/README.md)

## CI

GitHub Actions workflows run on push and pull request with least-privilege permissions (`contents: read`, no automated publishing or deployment):

- [`.github/workflows/ci.yml`](.github/workflows/ci.yml) — Rust formatting/check/test/clippy and Node.js 22 test suites
- [`.github/workflows/wasm.yml`](.github/workflows/wasm.yml) — WASM unit/integration tests, `@satspath/wasm` packaging, wallet-adapter & quickstart type-check, Chromium smoke tests, and clean Vite consumer build

## License

Root [`LICENSE`](LICENSE) is MIT (copied from `satspath/satspath`). `crates/satspath-sdk` declares `MIT OR Apache-2.0` matching the upstream workspace manifest; `@satspath/wasm` ships the MIT `LICENSE` and sets `"license": "MIT"`.
