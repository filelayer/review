# FR-P02: User B saw a file of user A in a listing

- Category: Proof with two real sessions against the running app
- Severity: high
- Can claim: confirmed (a literal setting or an observed answer from the app)
- Raised by: prove

## Why it matters

Observed: the listing B received holds A's file.

## When it is not a problem

A and B share a workspace that the file belongs to.

## How to fix it

Filter the listing query by the caller's user or workspace, taken from the session.
