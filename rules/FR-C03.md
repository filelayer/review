# FR-C03: Bucket CORS open to any origin allows only PUT, with a closed list of headers

- Category: CORS
- Severity: low
- Can claim: confirmed (a literal setting or an observed answer from the app)
- Raised by: static, storage

## Why it matters

Bucket CORS open to any origin that allows only PUT, with a closed list of headers, no credentials and no exposed header but ETag, and no other rule open to any origin that allows anything but PUT, is what signed uploads from a browser need: a page on any website can upload only with a URL your app signed. Shown as information, not as a problem; the finding names the headers allowed.

## When it is not a problem

Uploads go straight from the browser to the bucket, which is what this rule allows.

## How to fix it

Nothing is required. To narrow it, list your app's own origins in AllowedOrigins instead of "*".
