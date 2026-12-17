# FR-T01: User files are served inline from the app's own origin with a type that can run in the browser

- Category: Content types served inline
- Severity: high
- Can claim: suspected (read from code; the finding says what it depends on)
- Raised by: static, skill, prove, url

## Why it matters

An uploaded HTML or SVG file opened from your domain runs with your users' cookies and session.

## When it is not a problem

Risky types are refused at upload, or served as attachments, or from a separate domain.

## How to fix it

Serve user files with Content-Disposition: attachment unless the type is on a short safe list (images other than SVG, PDF with a sandbox CSP), and from a separate domain where possible.
