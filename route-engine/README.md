# GPS archive similarity (Wasm ABI v1)

The self-hosted module is built from `similarity.rs` with Rust 1.88.0, without dependencies:

    rustup target add wasm32-unknown-unknown
    rustc similarity.rs --edition=2021 --crate-type=cdylib --target wasm32-unknown-unknown -C opt-level=3 -C panic=abort -C strip=symbols -o similarity-v1.wasm

Publish the binary alongside the HTML, under `route-engine/`. No app-side Rust installation is needed. No host imports, network access or GPS permissions in the module. The browser requests it on demand in the admin archive. The page permits WebAssembly compilation via CSP without enabling JavaScript string evaluation.

Input: up to 24 sampled (lat, lng) pairs per slot, stored as little-endian f64. The JavaScript adapter recycles 256 slots during each province group's synchronous clustering. There is no 256-trip limit. The output is symmetrical coverage; a negative result delegates ambiguous boundary cases to the original JS scorer. Firebase reads, filtering, dates, grouping rules and writes are not part of this kernel.

Run `node --test tests/route-rust.test.cjs` from the app root for parity and fallback checks.
