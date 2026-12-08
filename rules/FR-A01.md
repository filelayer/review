# FR-A01: A file is read, streamed or signed for download without checking it belongs to the caller

- Category: Who can read or write whose files, in code
- Severity: high
- Can claim: suspected (read from code; the finding says what it depends on)
- Raised by: skill

## Why it matters

Any signed-in user, or anyone, who learns or guesses another file id can read that file.

## When it is not a problem

The ownership check lives in middleware, a wrapper, a helper or the query where clause; the files are public by design; the id needed first is a secret only the owner sees and nothing else exposes the object.

## How to fix it

Load the file record with the caller in the query (owner or workspace condition), return not found when it does not match, and only then read or sign the object.
