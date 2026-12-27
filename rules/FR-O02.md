# FR-O02: An upload's storage key has nothing of the owner or workspace in it

- Category: Whose each file is: owner and workspace in rows, keys and listings
- Severity: medium
- Can claim: suspected (read from code; the finding says what it depends on)
- Raised by: static

## Why it matters

Objects of every customer then sit side by side under one prefix: a key built from the file name lets two users overwrite each other, and with no workspace prefix you cannot list, move, limit or delete one customer's objects without reading your database for each key.

## When it is not a problem

The key is a random id the database maps to an owner, and the app never lists or deletes by prefix; or the bucket holds only public assets.

## How to fix it

Start every key with the workspace (or tenant) id and end it with a random id the server chooses (at least 122 random bits, as crypto.randomUUID gives): for example `${workspaceId}/${randomUUID()}`. Keep the file name in the database, not in the key.
