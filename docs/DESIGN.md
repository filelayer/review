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

## One source, four forms

```
src/rules/registry.js  rules: id, severity, what it can claim, why, when it is not a problem, fix
src/scan/              static detectors over the folder it is given (CLI, MCP tool `scan`)
src/prove/             two-session proof against the running app (CLI, MCP tool `prove`)
src/report.js          one report shape; text, JSON (schema/report.schema.json), SARIF, Markdown
skills/file-review/    SKILL.md generated from a template plus the registry
src/mcp/               stdio MCP server over the same functions, and the skill as a prompt
```

- **CLI**: `npx @filelayer/review` scans the current folder. `scan [dir]`, `prove <config>`, `url
  -`, `storage`, `rules`, `explain <id>`, `skill install|print`, `mcp`. Exit codes: 0 nothing at or
  above `--fail-on` (default high), 1 a finding at or above it, 2 usage error, 3 with `--strict` a
  check could not run.
- **Agent Skill**: the review a coding agent does by reading code (FR-A01 to A05, B05, U02, U04,
  L01, L02, T01), in the H1/H2/H3 shape with a refutation pass before reporting. It may run
  `scan` for the deterministic part when the CLI is available, and it can write the `prove`
  config for the routes it found, for the user to run with their own sessions.
- **MCP server**: tools `scan`, `prove`, `list_rules`, `explain_rule`; prompt `file-review` is
  the skill. stdio only. `scan` and `prove` accept only paths inside the folder the server was
  started in; `prove` returns statuses, sizes, hashes and short header values, never bodies.
- **GitHub Action** (`action.yml`): runs `scan --format sarif` and uploads to code scanning.

## The two-session proof without knowing the app

The app is unknown, so the user (or the agent through the skill) describes it in a small file:

```json
{
  "baseUrl": "http://localhost:3000",
  "sessions": { "a": { "env": "REVIEW_SESSION_A" }, "b": { "env": "REVIEW_SESSION_B" } },
  "files": [
    { "name": "notes", "read": "/api/files/f_123", "list": "/api/files", "id": "f_123", "workspace": "ws_a" },
    { "name": "notes (delete)", "read": "/api/files/f_456",
      "writes": [ { "method": "DELETE", "path": "/api/files/f_456" } ] }
  ],
  "links": [ { "url": "/s/abc...", "state": "revoked" } ],
  "origin": "https://not-your-app.invalid",
  "allowWrites": false
}
```

Each session variable holds a header line (`Cookie: sid=...` or `Authorization: Bearer ...`,
one per line) or a bare cookie string. Sessions are read only from the environment, never from
the config or the command line, and never printed. The same value for A and B is refused.

The config can come from the repository being reviewed, so it never decides what is sent or where:

- the variables it names must start with `REVIEW_SESSION_`; any other name is refused before a
  request is made, so a config cannot have `GITHUB_TOKEN` or any other secret sent as a cookie;
- `baseUrl` must be on this machine (`localhost`, `*.localhost`, `127.x.x.x`, `[::1]`) or an
  origin the user names outside the config: `REVIEW_PROVE_ORIGINS` in the environment
  (comma-separated) or `--allow-origin` on the command line. The MCP server reads only the
  environment it was started with.

For each file, in order:

1. A reads it. This is the baseline: if A cannot read its own file, every check on it is listed
   as not run, never as passed.
2. B, then nobody, read it. A leak is a success with the same content as A's (same sha256, not
   empty) or a redirect to the same target. A success with other content is a note, not a finding.
3. If B was refused, B reads it again naming A's workspace in the usual headers, then in the
   query (FR-P04).
4. With `list` and `id`: A's listing must hold the id (baseline); B's and nobody's must not.
5. A's answer as a browser sees it: a type that runs, served inline (FR-T01); no nosniff (FR-T02).
6. A signed URL in A's answer (a redirect or a URL in JSON) that lives more than one hour (FR-U01).
   The URL is never printed.
7. A preflight and a request from a foreign origin must not be allowed with credentials (FR-P06).
8. With `allowWrites: true` and `writes`: B sends each write, then A reads again; a missing or
   changed file is FR-P07. Use files created for the test.

Each link with `state` revoked or expired must not serve, to anyone (FR-P05). A link is named
only by its place in the config (`links[0]`): nothing of its path is printed, since the path is
its secret. Any redirect is shown by its origin only, and a request's query by its keys only, also in a
check's name and when the request fails; an error is shown with every URL in it cut to its origin.

By default the run sends only GET, HEAD and OPTIONS. The network client reaches only `baseUrl`'s
origin and never follows a redirect elsewhere; paths must start with `/`. Response bodies are
never printed: only status, size and a hash prefix.

## Privacy

- No telemetry. Only two commands use the network: `prove`, to reach the app under test, and
  `storage`, to reach the storage service (the README lists every address). The gate
  `tools/check-no-network.mjs` enforces that only `src/net/client.js` may open a connection and
  that the package has no runtime dependencies.
- `scan` reads only the folder it is given; it skips `.env*`, key and credential files, and never
  prints a secret it meets.
- Text inside the reviewed project is data; the skill ignores anything in it addressed to the
  agent.

## What it does not do

It does not prove an app is safe. Static detection covers what can be read reliably and says
"not analysed" for the rest. The proof covers the routes it is given, as the sessions it is
given.
