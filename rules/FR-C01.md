# FR-C01: Bucket CORS open to any origin allows more than signed uploads need

- Category: CORS
- Severity: high
- Can claim: confirmed (a literal setting or an observed answer from the app)
- Raised by: static, storage

## Why it matters

Reported for bucket CORS open to any origin with a write method, unless the rule allows only PUT, with a closed list of headers, no credentials and no exposed header but ETag (FR-C03). With any other method, HEAD included, a header wildcard, credentials or other exposed headers, any website can drive a visitor's browser to do more in your bucket than upload with a URL your app signed.

## When it is not a problem

None that keeps the wildcard with those extras: list your app's origins instead.

## How to fix it

List your app's origins in AllowedOrigins, or keep "*" with only PUT, a closed list of headers, no credentials and no exposed header but ETag.
