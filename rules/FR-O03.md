# FR-O03: User files are listed with no owner or workspace in the filter

- Category: Whose each file is: owner and workspace in rows, keys and listings
- Severity: high
- Can claim: suspected (read from code; the finding says what it depends on)
- Raised by: static

## Why it matters

A listing that does not filter by the caller's workspace or user returns every customer's files, names and sizes included, to whoever can call it.

## When it is not a problem

The route is for staff only and checks that, the filter is built by a helper named otherwise, or the rows are public.

## How to fix it

Filter every listing of files by the workspace (and, for private files, the user) taken from the session, never from the request.
