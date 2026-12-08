# FR-U04: The content type of an upload or a signed download is taken from the client

- Category: Signed and public URLs
- Severity: medium
- Can claim: suspected (read from code; the finding says what it depends on)
- Raised by: static, skill

## Why it matters

A user can store or serve HTML, SVG or script under your domain and have it run in another user's browser.

## When it is not a problem

The type is checked against an allow-list on the server before it is used, and risky types are served as attachments.

## How to fix it

Check the type on the server against an allow-list, and serve anything that can run in a browser as an attachment.
