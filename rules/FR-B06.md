# FR-B06: Anyone can list the bucket

- Category: Buckets and storage configuration
- Severity: high
- Can claim: confirmed (a literal setting or an observed answer from the app)
- Raised by: storage

## Why it matters

A listing hands out every object key, so private files with unguessable names stop being unguessable.

## When it is not a problem

The bucket holds only files that are public by design.

## How to fix it

Remove list permission for anonymous principals from the bucket policy and ACL, and keep public access blocking on.
