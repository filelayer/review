# FR-C02: The API allows any origin with credentials on file routes

- Category: CORS
- Severity: high
- Can claim: suspected (read from code; the finding says what it depends on)
- Raised by: static, prove

## Why it matters

Any website a signed-in user visits can call your file routes as that user and read the answers.

## When it is not a problem

The reflected origin is checked against a fixed list before it is echoed.

## How to fix it

Echo only origins from a fixed list, and never combine a wildcard or a reflected origin with credentials.
