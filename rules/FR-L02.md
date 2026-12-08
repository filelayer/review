# FR-L02: A share link cannot be revoked, or still works after it is revoked

- Category: Share links: expiry and revocation
- Severity: medium
- Can claim: suspected (read from code; the finding says what it depends on)
- Raised by: skill, prove

## Why it matters

An owner who shared by mistake has no way to take access back.

## When it is not a problem

Revocation exists and is checked on every request.

## How to fix it

Keep links as records, check the record on every request, and delete or mark it revoked when the owner takes it back.
