# FR-T02: File responses do not send X-Content-Type-Options: nosniff

- Category: Content types served inline
- Severity: low
- Can claim: confirmed (a literal setting or an observed answer from the app)
- Raised by: prove

## Why it matters

Browsers may guess a different, runnable type for a file than the one you declared.

## When it is not a problem

None for user content.

## How to fix it

Send X-Content-Type-Options: nosniff on every response that carries a user file.
