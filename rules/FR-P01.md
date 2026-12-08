# FR-P01: User B read a file of user A

- Category: Proof with two real sessions against the running app
- Severity: high
- Can claim: confirmed (a literal setting or an observed answer from the app)
- Raised by: prove

## Why it matters

Observed: the app returned A's file to B.

## When it is not a problem

A and B are in the same workspace and the file is shared with it (check the sessions you gave).

## How to fix it

Add the owner or workspace condition to the lookup of that route and return not found when it does not match.
