# FR-B01: A bucket policy lets anyone read objects

- Category: Buckets and storage configuration
- Severity: high
- Can claim: confirmed (a literal setting or an observed answer from the app)
- Raised by: static, storage

## Why it matters

Every object in the bucket, or under the prefix the policy names, is readable by anyone who knows or guesses its key.

## When it is not a problem

The bucket holds only files that are public by design (marketing assets, public avatars) and no user files.

## How to fix it

Remove the public statement; serve private files through short-lived signed URLs or through your app after an access check. Keep public assets in a separate bucket.
