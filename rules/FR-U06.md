# FR-U06: A signed URL uses a legacy version 2 signature

- Category: Signed and public URLs
- Severity: low
- Can claim: confirmed (a literal setting or an observed answer from the app)
- Raised by: url

## Why it matters

Signature Version 2 for S3 and V2 signing for Google Cloud Storage are both superseded, and record only an absolute expiry, so the lifetime the URL was given cannot be read back.

## When it is not a problem

None: the version is read from the URL.

## How to fix it

Sign with version 4 (Signature Version 4 for S3, V4 signing for Google Cloud Storage).
