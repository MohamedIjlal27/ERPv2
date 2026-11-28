# SoftPOS (tap-to-pay on a phone): real integration steps

**Status: NOT WORKING FOR REAL CARDS.** The staff app's terminal flow (S36–S40) runs on
`createFakeTerminal()`. It never reads a card, its `certified` flag is `false`, and every terminal screen
shows a "Demo terminal" warning. This document lists what it takes to make it real. Nothing below has
been done or tested.

## What the app already has

- `TerminalAdapter` interface (`packages/api/src/types.ts`): `isSupported()`, `collect()`, `cancel()`, `certified`.
- Flow: pick a table bill (or type an amount for the counter or events) → split (all / evenly / amount) → the guest picks a tip
  on the phone → tap screen → result. The bill amount is held with the same `reserve` rules as the QR flow, so a
  terminal payment and a guest's QR payment on one table can't both take the full amount.
- The money is recorded **only when the PSP confirms** (webhook → `provider_events` ledger → `capture_attempt`).
  The device's own "approved" is never trusted as proof of payment. A timeout shows "don't charge again yet".

## Steps to go live (in order)

| # | step | who | notes |
| --- | --- | --- | --- |
| 1 | Pick a PSP that offers SoftPOS / tap-to-pay **in the UAE** with a React Native or native SDK | you | Check coverage for UAE-issued cards, AED settlement, Apple Tap to Pay on iPhone availability in the UAE, and Android SoftPOS (MPoC) certification. Candidates to ask: your QR-payments PSP first, so one contract and one reconciliation. Don't assume availability; get it in writing. |
| 2 | Merchant / platform contract + KYC for each restaurant | you + PSP | Usually a platform ("connected accounts") model; each venue is onboarded and verified by the PSP. |
| 3 | Apple: request the **Tap to Pay on iPhone entitlement** for the staff app's bundle ID; accept Apple's terms in the developer account | you | Needs a paid Apple Developer account and Apple's approval. iPhone XS or newer, current iOS. |
| 4 | Android: the PSP's SoftPOS SDK typically needs device attestation (Play Integrity), NFC, a recent Android version, no root; some PSPs keep an allow-list of devices | you + PSP | Test on the actual devices staff will use. |
| 5 | Add the PSP SDK as an Expo **config plugin** + native module; build a **development build** (`eas build --profile development`) | dev | Expo Go can't load it. No ejecting needed (CNG). |
| 6 | Write `PspTerminalAdapter implements TerminalAdapter`: map `collect()` to the SDK's "collect payment intent", `cancel()` to its cancel, `isSupported()` to its readiness checks; set `certified = true` | dev | Server side: the `terminal-start` Edge Function creates the PSP terminal payment intent (amount fixed on the server) and returns its client secret / reference. |
| 7 | Webhooks: add the PSP's terminal events to `psp-webhook` (same ledger + dedupe) | dev | `payment.captured` → `capture_attempt`; failed/cancelled → `release_reservation`. |
| 8 | Receipts: card-present receipts may need extra fields (AID, application label, entry mode). Check the PSP's receipt requirements | dev | Add them to `receipts`. |
| 9 | Device registration: `terminal_devices` rows per phone; disable lost devices from the dashboard (S69, not built yet) | dev | |
| 10 | PSP certification / review of the integration, then a pilot venue with real low-value transactions | you + PSP | Only after this may the product say tap-to-pay works. |

## Compliance notes (not legal advice)

- Card data stays inside the PSP's SDK and its secure environment. Our code never sees the card number, PIN or
  track data, which keeps us out of most PCI DSS scope (the PSP will confirm which SAQ applies).
- PIN entry for amounts above the contactless limit must be handled by the PSP SDK's own PIN-on-glass screen if supported;
  never build a PIN pad.
- UAE: operate under the PSP's licence; whether your role needs a CBUAE licence or registration is a question for UAE counsel.
