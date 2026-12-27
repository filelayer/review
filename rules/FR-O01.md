# FR-O01: A table of user files has no column for its owner or workspace

- Category: Whose each file is: owner and workspace in rows, keys and listings
- Severity: medium
- Can claim: suspected (read from code; the finding says what it depends on)
- Raised by: static

## Why it matters

When a file row does not say whose it is, every check of who may read, list or delete it has to be rebuilt from somewhere else, and one forgotten join shows one customer's files to another. Nor can you list or delete everything of one customer when they leave.

## When it is not a problem

Ownership is kept in another table every query joins (a file_permissions or folder table), the files belong to the whole app (public assets, templates), or a later migration this scan did not see adds the column.

## How to fix it

Add a not-null column for the workspace (or tenant) and one for the user who uploaded, fill them from the session when the row is created, and index the workspace column.
