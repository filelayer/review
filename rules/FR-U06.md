# FR-U06: A signed URL uses the legacy Signature Version 2

- Category: Signed and public URLs
- Severity: low
- Can claim: confirmed (a literal setting or an observed answer from the app)
- Raised by: url

## Why it matters

Signature Version 2 is deprecated for S3 and records only an absolute expiry, so the lifetime it was given cannot be read back.

## When it is not a problem

None: the version is read from the URL.

## How to fix it

Sign with Signature Version 4.
