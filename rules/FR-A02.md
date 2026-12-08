# FR-A02: A file is written, replaced or deleted at a key or record chosen by the request

- Category: Who can read or write whose files, in code
- Severity: high
- Can claim: suspected (read from code; the finding says what it depends on)
- Raised by: skill

## Why it matters

A caller can overwrite or delete another user's file by naming its key or id.

## When it is not a problem

The key is built on the server under a prefix tied to the caller, or gets an unguessable server-generated part; a unique constraint makes the collision impossible; the route can only add new objects.

## How to fix it

Build object keys on the server from the caller's user or workspace id plus a random part, and check ownership of the record before any replace or delete.
