# FR-P04: Naming A's workspace in a header or the query gave B access

- Category: Proof with two real sessions against the running app
- Severity: high
- Can claim: confirmed (a literal setting or an observed answer from the app)
- Raised by: prove

## Why it matters

Observed: the app used the workspace the request named instead of the one in B's session.

## When it is not a problem

None: B is not a member of A's workspace in the sessions you gave.

## How to fix it

Take the workspace from the session, or check the named workspace against the caller's memberships.
