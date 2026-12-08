# FR-P05: A revoked or expired link still served the file

- Category: Proof with two real sessions against the running app
- Severity: high
- Can claim: confirmed (a literal setting or an observed answer from the app)
- Raised by: prove

## Why it matters

Observed: after A took the link back, it kept working.

## When it is not a problem

A cache in front of the app (a CDN) still holds the answer; it is then the cache that must be purged or bypassed.

## How to fix it

Check the link record on every request and stop serving it once revoked or expired; keep CDN lifetimes for private files shorter than the link's.
