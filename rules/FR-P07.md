# FR-P07: User B changed or deleted a file of user A

- Category: Proof with two real sessions against the running app
- Severity: high
- Can claim: confirmed (a literal setting or an observed answer from the app)
- Raised by: prove

## Why it matters

Observed: after B's request, A's file was gone or different.

## When it is not a problem

A and B share the workspace the file belongs to and B is allowed to edit it, or something else changed the file during the run.

## How to fix it

Check that the caller owns the file, or belongs to its workspace with a role that may edit, before any replace or delete.
