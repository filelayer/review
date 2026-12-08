# FR-P06: A file route answered a foreign origin with credentials allowed

- Category: Proof with two real sessions against the running app
- Severity: high
- Can claim: confirmed (a literal setting or an observed answer from the app)
- Raised by: prove

## Why it matters

Observed: a CORS preflight from an origin you did not list was allowed with credentials.

## When it is not a problem

None: the test origin is not one you own.

## How to fix it

Echo only origins from a fixed list, and never allow credentials with a wildcard or reflected origin.
