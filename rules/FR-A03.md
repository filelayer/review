# FR-A03: A route that serves, signs, lists, replaces or deletes private files has no authentication

- Category: Who can read or write whose files, in code
- Severity: high
- Can claim: suspected (read from code; the finding says what it depends on)
- Raised by: skill

## Why it matters

Anyone on the internet can reach existing private files through it.

## When it is not a problem

The route is a declared public surface (a share page limited to shared files); middleware covers it (check its matcher); the route can only add new objects.

## How to fix it

Require a session in the handler itself or in middleware whose matcher covers the route, and return 401 before touching storage.
