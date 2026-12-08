# FR-B05: Storage access rules let any signed-in user reach every file in a bucket

- Category: Buckets and storage configuration
- Severity: high
- Can claim: suspected (read from code; the finding says what it depends on)
- Raised by: static, skill

## Why it matters

A rule that checks only that the caller is signed in, or only the bucket name, gives every user every other user's files.

## When it is not a problem

A second rule or the object path already limits each user to their own folder.

## How to fix it

Tie the rule to the caller: compare the owner field or the first path segment with the signed-in user id, or with a workspace the user belongs to.
