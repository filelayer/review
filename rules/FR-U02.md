# FR-U02: A permanent public URL is handed out for a file that looks private

- Category: Signed and public URLs
- Severity: high
- Can claim: suspected (read from code; the finding says what it depends on)
- Raised by: static, skill

## Why it matters

An unsigned URL never expires and needs no session, so whoever gets it keeps access for good.

## When it is not a problem

The file is public by design.

## How to fix it

Return a short-lived signed URL, or stream the file through the app after an access check.
