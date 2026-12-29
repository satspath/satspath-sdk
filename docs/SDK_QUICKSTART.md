# SatsPath SDK Quickstart

This guide describes the APIs present in the checkout, not a promise of a
published package or a completed wallet integration. See the
[capability matrix](https://github.com/satspath/satspath/blob/2141ec422bf96f0c8193c5b209885c6ef015d819/docs/README.md), [tracked SDK work](https://github.com/satspath/satspath/blob/2141ec422bf96f0c8193c5b209885c6ef015d819/ROADMAP.md), and upcoming
per-wallet integration guides tracked in [#196](https://github.com/satspath/satspath/issues/196).

## 1. Build from source

### Browser WASM — preview

From the repository root, install Rust with the `wasm32-unknown-unknown` target,
Node.js `>=22.13` (for the Vite example and the repo's `node:sqlite` tests;
Vite 7 declares `^20.19.0 || >=22.12.0`), `wasm-pack`, and Binaryen (`wasm-opt`).
The verified build toolchain is Rust `1.100.1` (with `wasm32-unknown-unknown`),
Node.js `24.22.1`, `wasm-pack` `0.15.1`, and Binaryen `130` (CI tracks Rust
`stable` and Node.js `22`, pinning `wasm-pack` `0.15.1` and `binaryen@130.0.0`;
other Node.js `22.13+` and Rust patch releases are not individually pinned or
verified here). Then:

```bash
rustup target add wasm32-unknown-unknown
wasm-pack build crates/satspath-wasm --target web --release --out-dir ../../pkg/satspath-wasm
```

Serve the generated JS and `.wasm` files through your application bundler or an
HTTP server; do not load them from `file://`. Examples below assume the app serves
the generated module at `/satspath-wasm/satspath_wasm.js`.

You can build and install the `@satspath/wasm` tarball before it is published.
See the [package build and release checklist](../crates/satspath-wasm/README.md)
and the [Vite and React example](../examples/wasm-vite/README.md).
Registry publication is tracked in [#189](https://github.com/satspath/satspath/issues/189).
There are no source packages here for the previously documented
`@satspath/resolvers` or `@satspath/router` installs.

Browser WASM shares profile types, signature verification, and method validation
with native core. It supports signed profiles from a browser-local registry and
the native-style HTTPS well-known path. For earlier browser publishers, an HTTP
404 triggers a retry with the legacy `.json` suffix. Registry handles from one
`ChainResolver` share in-memory state, while fresh instances start empty. Add
a signed profile with `chain.local_registry.add_profile(profileJson)` and quote
it with `await chain.quote(alias, amountSats)`.

Persistent continuity, and transparency evidence are
available through native SatsPath. Browser BIP-353 discovery is exposed
separately through [`Bip353Resolver`](bip353_dns_resolution.md#browser-wasm).

| Capability | Browser WASM | Native Rust |
| --- | --- | --- |
| Signed profile and crypto | Shared core validation | Shared core validation |
| Local registry | In-memory state per resolver | On-disk registry and continuity policy |
| HTTPS discovery | Browser fetch and CORS | Native HTTP with DNS-address checks |
| Nostr | Read-only NIP-05 or pinned author with host relay reader | NIP-05 and relay resolver |
| BIP-353 | DoH with local RFC 9102 DNSSEC proof validation, separate discovery API | Hickory local DNSSEC in the resolver chain |
| Payable quote | On-chain BIP-21 preview | Policy-gated multi-rail handoffs |
| Approval and transparency | Host consumes and verifies separately | Native PaymentIntent and transparency validation |

### Read-only wallet adapter

Build the complete package with `node crates/satspath-wasm/scripts/build-package.mjs pkg/release`.
Install the local tarball built with `npm pack ./pkg/release`. The standalone
`wasm-pack` command above only generates the base module.

```typescript
import * as sdk from "@satspath/wasm/signed-profile";
import { createWalletAdapter, arkadeReaders, blinkReader } from "@satspath/wasm/wallet";
import type { ArkadeWalletLike } from "@satspath/wasm/wallet";

await sdk.default();
const adapter = createWalletAdapter(sdk);

export function inspectReceiveMethods(
  wallet: ArkadeWalletLike,
  readArkdInfo: () => Promise<unknown>,
  blinkAddress: string,
  readMetadata: (url: string) => Promise<unknown>,
  invoice?: string,
) {
  return adapter.inspect({
    network: "mainnet",
    amountSats: 1000,
    ...arkadeReaders(wallet, readArkdInfo),
    lightning: blinkReader(blinkAddress, readMetadata, invoice ? { invoice } : {}),
  });
}
```

Pass an initialized wallet that exposes `getBoardingAddress()` and `getAddress()`.
For a different wallet, supply one or more readers directly, for example
`onchain: () => receiveAddress`. Inspecting a single rail works too.
Return parsed JSON from the configured operator's `/v1/info` and the exact
Blink metadata URL passed to the reader. The host controls transport, permissions,
response limits and retries. Use HTTPS, omit credentials and refuse redirects.
Cached responses work offline. Never pass a signer or seed to a reader.

Inspection checks address encoding, network, Ark operator agreement and amount
bounds. An optional existing BOLT11 invoice must match the metadata hash,
amount and network, verify its signature and have at least 60 seconds left.
The adapter never calls the invoice callback during inspection. To compare
independent keys, pass an x-only `operatorPin` as the third Arkade argument
or a compressed `receiverPin` alongside the invoice. No key is learned from
the result. `canPay` and `ownershipVerified` always remain false.

Use `adapter.prepare` separately for a verified handoff. On-chain accepts
DNSSEC or a signed profile with an independent identity pin. Lightning needs
an ownership proof, independent identity and receiver pins and explicit
`requestInvoice: true`. This operation can request an invoice. The Ark
DNSSEC handoff supports Bitcoin mainnet (adapter input `network: "mainnet"`,
mapped to WASM/result `network: "bitcoin"`) and test networks including
Mutinynet, with an independently pinned ASP operator and full DNSSEC
verification. In all cases the wallet owns the confirmation UI, revalidation,
signing and broadcast.

`sdk/wallet-adapter` (`@satspath/wasm/wallet`) also exports two pure, read-only
preview helpers (no network I/O, never payable):

- `chooseLowestFeePreview(input)`: selects the lowest known `feeMsat` across
  compatible, unexpired, ownership-current rails (`onchain`, `lightning`, `ark`)
  matching `network`, `recipient`, and `amountSats`. Enforces provider-specific
  `minAmountMsat`/`maxAmountMsat` limits only when supplied, optional
  `maxFeeMsat`, and optional `requestedRail` (no fallback). Never treats missing
  or `null` fees as free; returns `status: "preview"` or `"no_route"`, always
  with `canPay: false` and no payment URI.
- `inspectArkadeLnurlMetadata(input)`: validates an exact
  `https://arkade.money/lnurl/<32 lowercase hex>` URL, `tag: "payRequest"`,
  exact same-origin callback `${url}/callback`, and provider-specific
  `minSendable`/`maxSendable` bounds against `amountSats`. Rejects invoice
  fields, never requests an invoice, and always returns `canPay: false`,
  `ownershipVerified: false`, and `checks.invoiceChecked: false`.

```typescript
import {
  chooseLowestFeePreview,
  inspectArkadeLnurlMetadata,
} from "@satspath/wasm/wallet";

const feePreview = chooseLowestFeePreview({
  amountSats: 1000,
  recipient: "bob@recipient.example",
  network: "mainnet",
  nowSec: 1_750_000_000,
  quotes: [/* host-supplied rail quotes */],
});

// Sample LNURL-pay request. Replace with your wallet response.
const arkadePayRequest = {
  tag: "payRequest",
  minSendable: 335000,
  maxSendable: 100000000,
  callback: "https://arkade.money/lnurl/0123456789abcdef0123456789abcdef/callback",
};
const lnurlCheck = inspectArkadeLnurlMetadata({
  url: "https://arkade.money/lnurl/0123456789abcdef0123456789abcdef",
  metadata: arkadePayRequest,  // Parsed payRequest JSON from the wallet.
  amountSats: 1000,
});
```

On the daemon side, `POST /v1/profile/methods` accepts `arkade_lnurl` as either
the exact HTTPS URL `https://arkade.money/lnurl/<32 lowercase hex>` or a
checksum-valid Bech32 `lnurl1…` / `LNURL1…` encoding of that URL (inspection
only; no ownership assertion or invoice request). Two-leaf Arkade default
contract ownership proofs (`ArkadeContractSignature`, see
[arkade_challenge.md](arkade_challenge.md)) still require wallet signer
integration — Arkade Connect is not a signature. For authenticated, read-only
mainnet pinned Ark discovery against an allowlisted remote domain, see
[`POST /v1/quote/remote`](mainnet_preflight.md#authenticated-remote-ark-preview-v1quoteremote)
(`POST /v1/quote` is unchanged).

Native Rust wallets can call `satspath_sdk::inspect_wallet_receivers(json, now)`
with Unix seconds and the same JSON fields, replacing each reader with its
returned value. See the [receiver fixtures](https://github.com/satspath/satspath/blob/2141ec422bf96f0c8193c5b209885c6ef015d819/crates/satspath-core/tests/wallet_inspection.rs)
and the [packaged adapter test](../crates/satspath-wasm/tests/wallet-adapter.mjs).

### Verify the npm release after publication

Once npm serves the package, dispatch **Verify published npm WASM SDK** in
this repository with the exact release version and full release commit SHA, or
run `bin/verify-published-wasm VERSION SOURCE_SHA` with Node 24. The check
verifies npm registry signatures, SLSA provenance bound to
`https://github.com/satspath/satspath-sdk`, and tarball integrity, then
type-checks and builds both entry points in a clean Vite project. Publishing
itself is not automated in `satspath-sdk`.

### Native Rust

For the [mainnet preflight](mainnet_preflight.md), an external native wallet can
call the resolver with a single immutable git dependency pinned to
`satspath/satspath-sdk` commit `0906a56940ee81c1b2105b27f16cb808d2158b10`,
which includes Ark mainnet support.

```toml
[dependencies]
satspath-sdk = { git = "https://github.com/satspath/satspath-sdk.git", rev = "0906a56940ee81c1b2105b27f16cb808d2158b10" }
```

When working inside this checkout or testing an uncommitted local copy, use a
path dependency from the repository root instead (adjust the path if your crate
lives elsewhere):

```toml
[dependencies]
satspath-sdk = { path = "crates/satspath-sdk" }
```

The [runnable SDK example](../crates/satspath-sdk/examples/mainnet_preflight.rs) uses
`Bip353Resolver` and `alias_handoffs::resolve_mainnet_preflight` for
on-chain only. Use a stable, private directory for identity continuity.
Enable Lightning only when the user is ready to request an invoice. For
Ark, pass the wallet's trusted HTTPS origin and independent x-only operator
pin. An SDK result can contain partial matches. Check the actual returned
methods and their expirations before presenting a choice.

The host app supplies the wallet integration. It checks the destination,
network, amount, liquidity and fees, and owns confirmation and signing.
Preflight only checks and prepares details, and it does not approve, sign, or
send a payment. The existing native preflight may still return other rails
that a wallet can pay later after its own checks. Mainnet remote preview
through `POST /v1/quote/remote` does not return a payment instruction. Mainnet
Ark DNSSEC handoffs are separate and use `resolve_ark_dns_handoff` with a
request set to `ArkNetwork::Bitcoin` in native Rust, or
`prepare_ark_handoff_async` and `adapter.prepare` in the browser, with full
DNSSEC and pinned ASP verification.

### Lower-level Rust APIs

Use immutable git dependencies pointing at `satspath/satspath` commit
`bce43884a58e7212103317befbef12c41bf18820`.

```toml
[dependencies]
satspath-core = { git = "https://github.com/satspath/satspath.git", rev = "bce43884a58e7212103317befbef12c41bf18820" }
satspath-router = { git = "https://github.com/satspath/satspath.git", rev = "bce43884a58e7212103317befbef12c41bf18820" }
```

Reference adapters are `BdkOnchainBridge`, `LdkLightningBridge`,
`BoltzTestnetSwapBridge` and `HostWalletSdkBridge` in
[`satspath_router::wallet_executor`](https://github.com/satspath/satspath/blob/2141ec422bf96f0c8193c5b209885c6ef015d819/crates/satspath-router/src/wallet_executor.rs).
They require host callbacks; naming an adapter is not a completed BDK/LDK integration.

## 2. Browser identity example — disposable test vector only

Install `bip39` in the example application. This illustrates the exported
identity-derivation API inside a trusted host-wallet boundary. Never pass a real
wallet seed to a website, daemon, or remote service. The returned identity secret
is not a spending key, but must still be protected and must never be logged.

The implementation uses a dedicated HMAC domain label containing `m/9737'/0'`;
that string is **not** evidence of BIP-32 child-key derivation.

```typescript
import init, {
  derive_identity_keypair_from_seed,
} from "/satspath-wasm/satspath_wasm.js";
import * as bip39 from "bip39";

await init();

// TEST ONLY: public BIP-39 vector. Never register this identity or fund its wallet.
const mnemonic =
  "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about";
const seed = bip39.mnemonicToSeedSync(mnemonic);
const identity = derive_identity_keypair_from_seed(seed, 0);
if (!identity) {
  throw new Error("Failed to derive SatsPath identity keypair");
}
console.log("SatsPath Identity Pubkey:", identity.pubkey_hex);
```

## 3. Browser quote wrapper — preview, never payment approval

The JS export currently accepts **`number`, not `bigint`**: a positive whole
number of sats, no greater than Bitcoin's supply (`2_100_000_000_000_000`).
All such satoshi values fit within JavaScript's safe integer range.

The wrapper below handles the response contract and errors. Its checks are not
a replacement for authenticated identity continuity, ownership, transparency,
or host-wallet validation. A quote flag is not proof of alias control. Current
WASM payable payload construction supports on-chain only; other rails are gated.

```typescript
import init, { quote } from "/satspath-wasm/satspath_wasm.js";

await init();

export async function resolveAndQuote(recipientAlias: string, amountSats: number) {
  if (!Number.isSafeInteger(amountSats) || amountSats < 1 || amountSats > 2_100_000_000_000_000) {
    throw new Error("Amount must be a positive whole number of sats within Bitcoin supply");
  }
  const quoteResult = await quote(recipientAlias, amountSats);
  switch (quoteResult.status) {
    case "ok": {
      if (quoteResult.recipient.profile_signature_verified !== true) {
        throw new Error("Recipient profile signature failed verification");
      }
      if (quoteResult.selected_method.type !== "Onchain") {
        throw new Error("Unsupported preview rail");
      }
      console.log("Selected Method:", quoteResult.selected_method.type);
      console.log("Estimated Fee (sats):", quoteResult.fee_sats);
      console.log("Preview Payload:", quoteResult.qr);
      return quoteResult;
    }
    case "invalid_signature":
      throw new Error(`Invalid profile signature for ${quoteResult.recipient.alias}`);
    case "no_route":
      throw new Error(`No viable payment rail: ${quoteResult.reason}`);
    case "not_registered":
      console.log("Recipient not registered; invite token:", quoteResult.invite.invite_id);
      return null;
    default:
      throw new Error("Unknown quote status");
  }
}
```

`not_registered` is part of the shared response type, but resolution failures can
reject the promise instead of returning that status. An invite is not escrow or
a production claim service. The browser smoke test loads the generated WASM in Chromium, verifies a signed
profile, and checks the one-satoshi quote through both local and fixture HTTPS
resolution. Run it with
`node crates/satspath-wasm/tests/browser-smoke.mjs pkg/satspath-wasm` after building.

## 4. Native wallet approval and dispatch

Obtain the quote with `quote_with_resolver` or the appropriate verified-profile
API. Native `ChainResolver` policy and daemon local-state resolution are distinct;
do not assume every transport supplies the same evidence. While native
`QuoteResponse` can format amount-bound Silent Payment (`sp=`) and address-backed
Ark (`ark=`) URIs for verified profiles, `prepare_payment_intent` and
`execute_quote_handoff` accept **only** standard on-chain addresses
(`silent_payment_pubkey: None`) and payee-bound `BOLT11` invoices.

For execution, use this exact sequence from
[`wallet_executor.rs`](https://github.com/satspath/satspath/blob/2141ec422bf96f0c8193c5b209885c6ef015d819/crates/satspath-router/src/wallet_executor.rs):

1. Populate a `TransactionalTransparencyStore` and obtain verified `HandoffTrust`
   and `HandoffTransparencyEvidence` for the current profile/checkpoint.
2. Call `prepare_payment_intent` with that evidence, quote, wallet network, exact
   amount, positive maximum fee, and the actual `Vec<ResolverSource>` observed.
3. Show the returned `PaymentIntent` fields to the payer. Only after genuine UI
   confirmation call `intent.approve(user_confirmed)` to obtain a single-use token.
4. Pass `&executor`, `&store`, `&trust`, `&evidence`, `&quote`, the single-use
   `approved` token, and `&ExecutionGatePolicy` to `execute_quote_handoff`. It
   reconstructs the intent from current state, compares the RFC 8785 digest, and
   rejects changed payment terms or identity state before invoking the host.

```rust
use satspath_core::{
    BitcoinNetwork, ExecutionGatePolicy, ProfileResolver, ResolverSource,
    Result as CoreResult, TransactionalTransparencyStore,
};
use satspath_router::{
    execute_quote_handoff, prepare_payment_intent, quote_with_resolver, BdkHostWallet,
    BdkOnchainBridge, HandoffExecutionReceipt, HandoffTransparencyEvidence, HandoffTrust,
    HostWalletSdkBridge, LdkHostNode, LdkLightningBridge, PaymentIntent,
};

pub async fn approve_and_dispatch<R, W, L, F>(
    resolver: &R,
    store: &TransactionalTransparencyStore,
    trust: &HandoffTrust,
    evidence: &HandoffTransparencyEvidence,
    resolver_sources: Vec<ResolverSource>,
    network: BitcoinNetwork,
    recipient: &str,
    amount_sats: u64,
    max_fee_sats: u64,
    bdk_wallet: W,
    ldk_node: L,
    policy: &ExecutionGatePolicy,
    confirm_in_host_ui: F,
) -> CoreResult<HandoffExecutionReceipt>
where
    R: ProfileResolver + Sync + ?Sized,
    W: BdkHostWallet,
    L: LdkHostNode,
    F: FnOnce(&PaymentIntent) -> bool,
{
    let quote = quote_with_resolver(resolver, recipient, amount_sats).await;
    let intent = prepare_payment_intent(
        store,
        trust,
        evidence,
        &quote,
        network,
        amount_sats,
        max_fee_sats,
        resolver_sources,
    )?;

    let user_confirmed = confirm_in_host_ui(&intent);
    let approved = intent.approve(user_confirmed)?;

    let bridge = HostWalletSdkBridge::new(
        network,
        BdkOnchainBridge::new(network, 5, 50, bdk_wallet),
        LdkLightningBridge::new(network, 100, ldk_node),
    );
    execute_quote_handoff(&bridge, store, trust, evidence, &quote, approved, policy).await
}
```

Do not synthesize witness evidence or provenance to make an example execute.
The current daemon does not supply a completed witness-quorum integration.
Missing evidence must fail, not be bypassed.

**Never dispatch SatsPath quotes directly through legacy `pay_bolt11` or
`send_onchain` calls.** Those bypass the approval contract. The host implements
fee-bound adapter methods, retains spending keys, and performs signing/broadcast.
For the exact contract and limitations, see [PaymentIntent](payment_intent.md),
[native adapter/dispatch tests](https://github.com/satspath/satspath/blob/2141ec422bf96f0c8193c5b209885c6ef015d819/crates/satspath-router/tests/wallet_executor_integration.rs),
and the remaining third-party wallet integration guide and conformance profile scope
tracked in [#196](https://github.com/satspath/satspath/issues/196).

BOLT12, Ark, Silent Payments and swap approval paths remain capability-gated.
An amountless receive pointer is not an approved amount-bound payment.

## 5. API source references

| API | Actual surface | Notes |
| --- | --- | --- |
| `derive_identity_keypair_from_seed` | WASM `(Uint8Array, number)` | Returns identity keypair or `undefined`; host-local only |
| `verify_signed_profile` | WASM `(string) -> boolean` | Input is serialized signed-profile JSON; no alias attestation implied |
| `quote` | JS `(string, number) -> Promise` | Prototype high-level resolver; errors may reject |
| `quote_with_resolver` | Native router | Returns `QuoteResponse`; inspect status before preparing intent |
| `prepare_payment_intent` | Native router | Requires current evidence, source provenance and fee cap |
| `execute_quote_handoff` | Native router | Requires single-use host approval; revalidates before dispatch |

The generated `.d.ts` and actual Rust signatures are authoritative for the
checkout. Run `node --test docs/tests/*.test.mjs` for documentation checks; this
does not compile WASM or certify a TypeScript application against generated types.

## 6. Typed handoffs from Rust and WASM

The Rust API `satspath_sdk::sdk_handoff::resolve_bip353_handoff` and
the browser's `Bip353Resolver.prepare_handoff_async` share amount, network
and freshness checks for records that advertise one payment rail. Both return
the payment URI and the DNSSEC proof's expiry in Unix seconds. The browser verifies DNSSEC via its existing DoH
resolver. Choose `onchain` or `silent_payment` for a direct DNS instruction.

Run the [native Rust example](https://github.com/satspath/satspath/blob/2141ec422bf96f0c8193c5b209885c6ef015d819/crates/satspath-core/examples/dns_handoff.rs)
with a public signet alias that accepts the example's amount.

```typescript
import init, { Bip353Resolver, type Bip353Handoff } from "/satspath-wasm/satspath_wasm.js";

await init();
const resolver = new Bip353Resolver();
const handoff: Bip353Handoff = await resolver.prepare_handoff_async({
  alias: "alice@example.com",
  amount_sats: 21000,
  network: "signet",
  rail: "onchain",
});
console.log(handoff.proof.expires_at, handoff.payment_uri);
```

On native Rust, `resolve_signed_profile_handoff` accepts the same request shape
and an independently verified profile identity public key. It checks the profile
signature and the selected on-chain method's ownership proof. The result
includes the key and earliest known expiry. The default browser package supports
typed DNSSEC handoffs. For pinned signed on-chain profiles in the browser,
import from `@satspath/wasm/signed-profile` and call
`ChainResolver.prepare_profile_handoff_async(request, identityPin)`.

For a Lightning Address in native Rust, set `HandoffRail::Lightning` and call
`satspath_sdk::sdk_handoff::resolve_lightning_handoff` with a profile resolver,
the request, the independently known profile identity key and the receiver
node key. The SDK refreshes the receiver-bound well-known proof, requests an
invoice, and checks its payee, network, amount and expiry. The result contains a
BOLT11 invoice in `payment_uri` and the earliest expiry of the invoice, proof
and profile.

The signed-profile browser build also exposes
`ChainResolver.prepare_lightning_handoff_async(request, identityPin, receiverPin)`.
The profile, ownership and LNURL endpoints require CORS. In WASM, the invoice
callback uses the same HTTPS origin as the Lightning Address metadata, except on
mainnet for `<user>@blink.sv` where the WASM metadata validator requires the
exact callback `https://lnurl.blink.sv/lnurlp/blink.sv/<user>/invoice`, a
matching `text/identifier` metadata entry, and a 1-64 character ASCII
alphanumeric, `_`, or `-` username before requesting an invoice (rejecting
metadata that omits a matching `text/identifier`). Native Rust does not run that
Blink metadata validator. It requests the invoice and then applies the same
proof and signed BOLT11 checks as WASM.

```typescript
import init, {
  ChainResolver,
  type LightningHandoffRequest,
} from "@satspath/wasm/signed-profile";

await init();
const resolver = new ChainResolver();
export async function prepareLightning(
  request: LightningHandoffRequest,
  identityPin: string,
  receiverPin: string,
) {
  return resolver.prepare_lightning_handoff_async(request, identityPin, receiverPin);
}
```

For native Ark, use `HandoffRequest<ArkNetwork>` with `HandoffRail::Ark` and
call `satspath_sdk::sdk_handoff::resolve_ark_dns_handoff` with the ASP origin
and its independent operator pin. Pass `ArkNetwork::Bitcoin` for Bitcoin
mainnet, or a test network such as Mutinynet. The result keeps that exact Ark
network, and the verifier checks the full DNSSEC proof, `ark`/`tark` HRP
match, and pinned ASP network and VTXO limits. This only prepares a handoff
and does not approve, sign, or send a payment.

For a DNSSEC BOLT12 offer in native Rust, use `HandoffRail::Bolt12` with
`resolve_bolt12_dns_handoff`. The configured HTTPS gateway returns the invoice.
The SDK returns it in the same handoff shape and limits its validity to the
earliest DNS, offer or invoice expiry.

The `@satspath/wasm/signed-profile` browser build exposes Ark DNSSEC handoffs
(Bitcoin mainnet as `network: "bitcoin"` and test networks including
Mutinynet) through
`Bip353Resolver.prepare_ark_handoff_async(request, aspBaseUrl, operatorPin)`,
and test-network-only BOLT12 deliveries through
`Bip353Resolver.prepare_bolt12_handoff_async(request, gatewayBaseUrl)`.
Through `@satspath/wasm/wallet`, pass `network: "mainnet"` to
`adapter.prepare`; it maps the request to WASM `"bitcoin"` and verifies the
result returns `network: "bitcoin"`. Mismatched networks are rejected.
The ASP and BOLT12 gateway must permit CORS for your application. Supply the
ASP and operator key from the wallet's independent configuration. The Ark
result carries the BIP-321 URI. The BOLT12 result carries the invoice itself.
Use `payment_uri` with a wallet that supports the selected rail and verify
`proof.expires_at` before presenting an approval.

```typescript
import {
  Bip353Resolver,
  type ArkHandoffRequest,
  type Bolt12HandoffRequest,
} from "@satspath/wasm/signed-profile";

export async function prepareArk(
  resolver: Bip353Resolver,
  request: ArkHandoffRequest,
  aspBaseUrl: string,
  operatorPin: string,
) {
  return resolver.prepare_ark_handoff_async(request, aspBaseUrl, operatorPin);
}

export async function prepareBolt12(
  resolver: Bip353Resolver,
  request: Bolt12HandoffRequest,
  gatewayBaseUrl: string,
) {
  return resolver.prepare_bolt12_handoff_async(request, gatewayBaseUrl);
}
```

### Cargo and WASM packaging rehearsal

The [WASM SDK workflow](../.github/workflows/wasm.yml) archives the standalone
Rust SDK and exercises a clean path-dependency consumer via
`bin/build-rust-sdk`, builds and smoke-tests `@satspath/wasm` (uploading the
packed tarball with `gitHead`), and runs `bin/verify-sdk-pair` to confirm
matching version, source commit SHA, and SHA-256 digests across both artifacts.
Download `cargo-sdk-rehearsal` and `wasm-sdk-rehearsal` from the same run to
re-verify locally with
`bin/verify-sdk-pair CARGO_DIR WASM_DIR EXPECTED_CHECKOUT_SHA`. No automated
publishing or deployment runs from this repository.

### Estimate a direct Ark transfer

Pass the fresh, authenticated response from the local daemon's
`POST /v1/quote/remote` directly to the wallet adapter. Never accept a preview
from a payment link or another untrusted source.

```js
import * as arkade from "@arkade-os/sdk";
import { previewArkadeFee } from "@satspath/wasm/wallet";

const estimate = await previewArkadeFee(arkade, remotePreview, 5);
```

Arkade SDK 0.5.24 quotes a static zero fee on its direct Ark rail. This
estimate requires no wallet, checks no balance and selects no VTXOs.
Keep it separate from verified wallet quotes and route selection. Even when
`withinCap` is true, `canPay` stays false. Both ownership proofs and a
wallet-confirmed final cost are still required for the pilot.

### Nostr alias validation in the browser

Use `resolveNostrAlias` from `@satspath/wasm/wallet` with a trusted relay reader, NIP-01 signature checker such as `verifyEvent` from nostr-tools, and the initialized WASM `verify_signed_profile`. The caller controls the relay allowlist and timeout. Pass a previously pinned 32-byte hex author to skip HTTP, or supply a browser fetch implementation to resolve NIP-05. Do not use an unrestricted server-side fetch with untrusted names. The browser verifies the latest matching kind 30078, the SatsPath signature, signer, alias, revocation and expiry. It requires a finite expiry. The result is read-only. A relay may withhold newer events. Keep payment authorization and continuity checks separate.

### Mainnet daemon alias discovery

Native Rust exposes `satspath_sdk::hosted_alias::discover(alias, amount_sats, rail)`
with `MainnetRecord::{Ark, LightningProfile, Onchain}`. For browser discovery, import
`@satspath/wasm/signed-profile` or add `--features signed-profile-handoff`
to the source build command above. The default build omits this API.
Use `Bip353Resolver.discover_mainnet_async(alias, amountSats, rail)` with
`ark`, `lightning` or `onchain`. It returns JSON containing the actual DNS proof name.
Use this for unpinned discovery. Keep the logical alias for profile lookup and receipts.
Verify the profile commitment, receiver and invoice for Lightning or run the applicable
direct handoff checks before payment. Discovery alone requests no invoice.

The native `hosted_alias` module exposes `prepare_ark` and `prepare_onchain` for
direct records. Both verify the companion name and preserve it in the proof.
For a managed signed Lightning profile, call `request_invoice` with consent,
send the serialized request to `INVOICE_ENDPOINT` using the daemon's same-origin
transport, then consume the request with `finish` and the decoded response.
Reject redirects, limit the response to 16 KiB and use a 10-second timeout.
The SDK never submits a payment.
