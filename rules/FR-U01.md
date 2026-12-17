# FR-U01: A signed download URL lives longer than one hour

- Category: Signed and public URLs
- Severity: medium
- Can claim: confirmed (a literal setting or an observed answer from the app)
- Raised by: static, prove, url

## Why it matters

Anyone who gets the URL (a forwarded email, a log, browser history) can read the file until it expires, and a signed URL cannot be taken back before that.

## When it is not a problem

The files are public by design, or the long lifetime is a deliberate, documented choice for a known client.

## How to fix it

Sign downloads for minutes, not hours or days, and sign again when the user asks again.
