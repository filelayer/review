# FR-L01: Share links never expire

- Category: Share links: expiry and revocation
- Severity: medium
- Can claim: suspected (read from code; the finding says what it depends on)
- Raised by: skill

## Why it matters

A link shared once keeps working for anyone who has it, long after it was needed.

## When it is not a problem

Links are meant to be permanent and the files behind them are public by design.

## How to fix it

Store an expiry with each link and refuse it after that time; let the owner choose a shorter one.
