# SatsPath WASM

The browser SDK verifies native SatsPath signed profiles, validates BIP-353
DNSSEC payment instructions, and produces preview quotes for on-chain Bitcoin
addresses.

```ts
import init, { quote, verify_signed_profile } from "@satspath/wasm";

await init();
const quoteResult = await quote("alice@example.com", 1000);
if (quoteResult.status === "ok") console.log(quoteResult.qr);
```

Use the default web export with Vite or browser-native ES modules.
`@satspath/wasm/bundler` is available for bundlers that support static WASM
imports. Use `@satspath/wasm/signed-profile` for typed signed on-chain profiles
and Lightning Address handoffs. Its static-WASM counterpart is
`@satspath/wasm/signed-profile/bundler`. All exports include TypeScript declarations.
Post-quantum cryptography is available in a separate opt-in source build.

## Browser DNS lookups

The BIP-353 resolver requires matching instructions and locally validated DNSSEC
proofs from Cloudflare and Google. It sends binary DNS messages by POST to
Cloudflare. Google does not support the browser preflight for this POST, so its
request uses RFC 8484 GET. The URL contains the encoded DNS question and may
appear in provider logs. The question includes the public alias and never the
payment amount. Both requests omit credentials and referrers, disable browser
caching and reject redirects. CORS still exposes the app origin to both providers.

## Wallet adapter

Use the complete package for the typed adapter. Supply your own read-only
functions for one or more mainnet receive methods. These may use cached data.

```ts
import * as sdk from "@satspath/wasm/signed-profile";
import { createWalletAdapter } from "@satspath/wasm/wallet";

await sdk.default();
const adapter = createWalletAdapter(sdk);
export const checkAddress = (address: string) =>
  adapter.inspect({ network: "mainnet", amountSats: 1000, onchain: () => address });
```

The same entry point exports `arkadeReaders` and `blinkReader`. See the
wallet example in the source checkout at `docs/SDK_QUICKSTART.md`
for the full example. Inspection cannot authorize a payment or prove ownership.
The separate `prepare` method can resolve a handoff but cannot sign or send funds.

## Build and release

1. Use Rust with the `wasm32-unknown-unknown` target (`rustup target add wasm32-unknown-unknown`),
   Node.js `>=22.13` (covers both the Vite example, whose Vite 7 package declares
   `^20.19.0 || >=22.12.0`, and the repo's `node:sqlite` tests), `wasm-pack`, and
   Binaryen (`wasm-opt`). The verified build toolchain is Rust `1.100.1` (with
   `wasm32-unknown-unknown`), Node.js `24.22.1`, `wasm-pack` `0.15.1`, and Binaryen
   `130` (CI tracks Rust `stable` and Node.js `22`, pinning `wasm-pack` `0.15.1`
   and `binaryen@130.0.0`; other Node.js `22.13+` and Rust patch releases are not
   individually pinned or verified here).
2. Run `node crates/satspath-wasm/scripts/build-package.mjs pkg/release` (uses `--locked`
   against the committed `Cargo.lock` when present; run `cargo generate-lockfile` first if
   regenerating dependencies).
3. Verify the tarball in a clean project using `crates/satspath-wasm/tests/wallet-adapter.mjs`,
   `crates/satspath-wasm/tests/typecheck-quickstart.mjs`, `bin/test-wasm-package`, and
   `examples/wasm-vite`. Run `crates/satspath-wasm/tests/browser-smoke.mjs` against the
   generated package.
4. Check the crate version and release tag before packing. A protocol-breaking public API
   or wire change requires a major release, including the move from 0.x to 1.0.
5. Publishing is intentionally manual / not automated in this repository.

The build reports raw, gzip, and Brotli WASM sizes for both targets. The
default bundle budget is **under 500,000 bytes with Brotli compression**.
