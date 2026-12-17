# FR-B08: Deleted files stay retrievable as old versions

- Category: Buckets and storage configuration
- Severity: medium
- Can claim: confirmed (a literal setting or an observed answer from the app)
- Raised by: storage

## Why it matters

With versioning on and no expiry for old versions, a file a user deleted can still be read by anyone with access to versions.

## When it is not a problem

Keeping old versions is a deliberate retention policy that users are told about.

## How to fix it

Add a lifecycle rule that expires noncurrent versions, with the retention your users were promised.
