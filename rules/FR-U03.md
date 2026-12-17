# FR-U03: A presigned upload does not limit the size of what is uploaded

- Category: Signed and public URLs
- Severity: medium
- Can claim: confirmed (a literal setting or an observed answer from the app)
- Raised by: static, url

## Why it matters

Whoever holds the URL can upload a file of any size into your bucket, at your cost.

## When it is not a problem

The size is limited elsewhere before the object is accepted (a check on completion that deletes oversized objects).

## How to fix it

Add a content-length-range condition to presigned POST policies, or sign the exact ContentLength into presigned PUT URLs.
