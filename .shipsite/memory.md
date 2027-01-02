# Site memory

<!-- site-memory/1 -->

What this site's agents (the engineer, its repairs, the designer and the maker) decided and learned, so a mistake fixed once stays fixed.
Every build, repair and design run reads it first. It is your file: edit, add or delete any line, and add sections of your own.
One line per entry: `- date · what — why: reason (from where)`.
An owner decision that relays your words reads `- date · intent — owner's words: "…" — examples, not rules: … — why: …`: your words kept verbatim, the intent in one sentence, and what you named only as an example.

## Owner decisions
_(none yet)_

## Never do
_(none yet)_

## Product decisions
_(none yet)_

## Open issues
- 2027-01-02 · QA keeps finding: route-1:tool-floor-sample-exec-failed:draft-revision:keep-facts: expected state success, observed error — why: it blocked 2 QA rounds; fix its cause, and check an earlier fix did not bring it back [seen 2×] (from run_551496b4-113-infra-qa)

## Lessons
- 2027-01-01 · The primary keyword sat at 0.988%, just under its 1% floor — place it naturally in hero, section bodies and FAQ answers to stay in the 1-3% band, never twice in one sentence. — why: QA sent it back on / (from copy agent)
- 2027-01-01 · Never seed wrangler.toml with invented WAFFO_PRODUCT_*/WAFFO_STORE_ID values: Waffo products and the store exist only after the owner's payment keys arrive, created/looked up by the store command in owner-accounts.md. Un — why: t10: placeholder ids I wrote made /api/pay/status report three non-existent products; removed the WAFFO_* vars until real products exist. (from run_12cb33a8-5c6)
