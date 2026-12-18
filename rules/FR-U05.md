# FR-U05: A signed URL was signed with a long-term access key

- Category: Signed and public URLs
- Severity: medium
- Can claim: confirmed (a literal setting or an observed answer from the app)
- Raised by: url

## Why it matters

A signed URL cannot be revoked on its own. Taking it back means disabling the key, and with it every other URL signed with that key.

## When it is not a problem

None for the key type: it is read from the URL. Whether that matters depends on how many URLs the key signs.

## How to fix it

Sign URLs with temporary credentials from a role (for example AWS STS) or, on Azure, with a user delegation key, so one key does not stand behind every URL you have issued. On Azure you can also bind a service SAS to a stored access policy, which can be revoked without rotating the account key.
