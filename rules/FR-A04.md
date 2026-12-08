# FR-A04: The workspace, organization or tenant is taken from what the browser sends

- Category: Who can read or write whose files, in code
- Severity: high
- Can claim: suspected (read from code; the finding says what it depends on)
- Raised by: static, skill

## Why it matters

A user of one workspace can name another workspace in a header, the query or the body and act on its files.

## When it is not a problem

The value from the request is then checked against the caller's memberships before use.

## How to fix it

Take the workspace from the session, or check the requested workspace against the caller's memberships and refuse when it is not one of them.
