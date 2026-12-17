# FR-C01: Bucket CORS lets any origin write

- Category: CORS
- Severity: high
- Can claim: confirmed (a literal setting or an observed answer from the app)
- Raised by: static, storage

## Why it matters

Any website can drive a visitor's browser to upload into your bucket with URLs your app signed.

## When it is not a problem

None that keeps the wildcard: list your app's origins instead.

## How to fix it

List your app's origins in AllowedOrigins for PUT, POST and DELETE.
