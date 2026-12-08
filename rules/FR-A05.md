# FR-A05: A role or permission is granted by default when the membership lookup finds nothing

- Category: Who can read or write whose files, in code
- Severity: high
- Can claim: suspected (read from code; the finding says what it depends on)
- Raised by: static, skill

## Why it matters

Someone your records do not place in the workspace still gets a role, and with it access to the workspace's files.

## When it is not a problem

Every branch of the expression comes from a membership you already checked.

## How to fix it

Return no role (and refuse) when the user is not a member; never fall back to a fixed role.
