# FR-B02: Public access blocking is turned off for a bucket

- Category: Buckets and storage configuration
- Severity: medium
- Can claim: confirmed (a literal setting or an observed answer from the app)
- Raised by: static, storage

## Why it matters

One later policy or ACL change is enough to make user files public, with nothing to stop it.

## When it is not a problem

The bucket is meant to be public and holds no user files.

## How to fix it

Turn on all four public access block settings for buckets that hold user files.
