# FR-L03: Share tokens or file ids are generated with a guessable source

- Category: Share links: expiry and revocation
- Severity: high
- Can claim: confirmed (a literal setting or an observed answer from the app)
- Raised by: static

## Why it matters

Math.random, timestamps and counters can be predicted or enumerated, so links and ids can be found without being given.

## When it is not a problem

The value is not used as an access secret anywhere.

## How to fix it

Generate tokens with a cryptographic source (crypto.randomBytes, crypto.randomUUID) and at least 122 random bits, as crypto.randomUUID gives.
