# FR-B07: Incomplete multipart uploads are never cleaned up

- Category: Buckets and storage configuration
- Severity: low
- Can claim: confirmed (a literal setting or an observed answer from the app)
- Raised by: storage

## Why it matters

Parts of abandoned uploads stay in the bucket, invisible in listings, holding data no one can see and costing storage.

## When it is not a problem

The app never uses multipart uploads.

## How to fix it

Add a lifecycle rule that aborts incomplete multipart uploads after a few days.
