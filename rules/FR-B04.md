# FR-B04: A storage bucket or file store is declared public

- Category: Buckets and storage configuration
- Severity: high
- Can claim: confirmed (a literal setting or an observed answer from the app)
- Raised by: static, storage

## Why it matters

Files stored there are served to anyone with the URL, with no access check by the app.

## When it is not a problem

The store holds only files that are public by design.

## How to fix it

Declare the bucket private and serve user files through signed URLs or through the app after an access check.
