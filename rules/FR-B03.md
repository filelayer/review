# FR-B03: Objects are written with a public-read ACL

- Category: Buckets and storage configuration
- Severity: medium
- Can claim: confirmed (a literal setting or an observed answer from the app)
- Raised by: static

## Why it matters

Each object written this way can be read by anyone with its URL, whatever the app checks.

## When it is not a problem

These objects are public by design and are not user files.

## How to fix it

Write user files without a public ACL (private is the default) and hand out signed URLs after an access check.
