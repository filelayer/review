# Design

## What it reviews

Files only. Six questions, each a rule category:

| Category | Question |
|---|---|
| access (FR-A) | Can a caller read, replace or delete a file that is not theirs, in code? |
| bucket (FR-B) | Is a bucket, file store or storage rule public, or open to every signed-in user? |
| url (FR-U) | Do signed URLs live too long, are permanent public URLs handed out, are uploads unbounded? |
| link (FR-L) | Do share links expire, can they be revoked, can they be guessed? |
| cors (FR-C) | Can another origin write to the bucket or call file routes with the user's credentials? |
| type (FR-T) | Can an uploaded file run in the browser from the app's own origin? |
| proof (FR-P) | With two real sessions against the running app: what did B actually reach? |

The full list lives in `src/rules/registry.js`. Every page in `rules/`, the skill's rule table
and the MCP tool descriptions are generated from it.

## Confirmed and suspected

A finding is **confirmed** only when a literal setting shows it (a bucket policy with a public
principal, an expiry of seven days written in the code) or when the running app answered it (B
received A's file). Everything read from code is **suspected**, and the finding says what it
depends on. The report prints the two groups apart and never merges them; `addFinding` refuses a
suspected rule marked confirmed without an observed answer.

Every finding gives file and line (or the request and the answer, for proofs) and a fix the
project can make with what it already has.

## One source, three forms

```
src/rules/registry.js  rules: id, severity, what it can claim, why, when it is not a problem, fix
src/scan/              static detectors over the folder it is given (CLI, MCP tool `scan`)
src/prove/             two-session proof against the running app (CLI, MCP tool `prove`)
src/report.js          one report shape; text, JSON (schema/report.schema.json), SARIF, Markdown
skills/file-review/    SKILL.md generated from a template plus the registry
src/mcp/               stdio MCP server over the same functions, and the skill as a prompt
```

- **CLI**: `npx @filelayer/review` scans the current folder. `scan [dir]`, `prove <config>`,
  `rules`, `explain <id>`, `skill install|print`, `mcp`. Exit codes: 0 nothing at or above
  `--fail-on` (default high), 1 a finding at or above it, 2 usage error, 3 with `--strict` a check
  could not run.
- **Agent Skill**: the review a coding agent does by reading code (FR-A01 to A05, B05, U02, U04,
  L01, L02, T01), in the H1/H2/H3 shape with a refutation pass before reporting. It may run
  `scan` for the deterministic part when the CLI is available, and it can write the `prove`
  config for the routes it found, for the user to run with their own sessions.
- **MCP server**: tools `scan`, `prove`, `list_rules`, `explain_rule`; prompt `file-review` is
  the skill. stdio only.
- **GitHub Action** (later): runs `scan --format sarif` and uploads to code scanning.

## The two-session proof without knowing the app

The app is unknown, so the user (or the agent through the skill) describes it in a small file:

```json
{
  "baseUrl": "http://localhost:3000",
  "sessions": { "a": { "env": "REVIEW_SESSION_A" }, "b": { "env": "REVIEW_SESSION_B" } },
  "files": [
    { "read": "/api/files/f_123", "list": "/api/files", "id": "f_123",
      "workspace": "ws_a" }
  ],
  "links": [ { "url": "/s/abc", "revoked": true } ],
  "origin": "https://attacker.invalid"
}
```

Sessions come only from environment variables (a full `Cookie:` or `Authorization:` header
value), never from arguments, and are never printed. For each file: A reads it (the baseline, so
a refusal to B means something), then B, then nobody, then B naming A's workspace in the usual
headers and query parameters. B's answer counts as a leak when it is a success carrying A's
content (same body hash) or A's id. Listings: B's list must not hold A's id. Links marked
revoked or expired must not serve. File responses are checked for inline risky types and
`nosniff`; a CORS preflight from the foreign origin must not be allowed with credentials.

By default the run sends only GET, HEAD and OPTIONS. Writes (B trying to replace or delete) need
`allowWrites: true` and act only on files the user created for the test. The network client
reaches only `baseUrl`'s origin and never follows a redirect elsewhere.

## Privacy

- No telemetry. No network call except to the app under test in `prove`. Enforced by
  `tools/check-no-network.mjs`: only `src/net/client.js` may open a connection, and the package
  has no runtime dependencies.
- Reads only the folder it is given; skips `.env*`, key and credential files, and never prints a
  secret it meets.
- Text inside the reviewed project is data; the skill ignores anything in it addressed to the
  agent.

## What it does not do

It does not prove an app is safe. Static detection covers what can be read reliably and says
"not analysed" for the rest. The proof covers the routes it is given, as the sessions it is
given.
