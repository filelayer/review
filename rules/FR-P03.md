# FR-P03: Without a session, a private file was reachable

- Category: Proof with two real sessions against the running app
- Severity: high
- Can claim: confirmed (a literal setting or an observed answer from the app)
- Raised by: prove

## Why it matters

Observed: the route answered with the file to a request that carried no session.

## When it is not a problem

The file is public by design.

## How to fix it

Require a session on that route and return 401 before touching storage.
