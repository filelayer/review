# @filelayer/review

A free reviewer of user-file security for any app and any stack. It answers one
question: can someone read, change or delete files that are not theirs?

It looks at who can read or write whose files, buckets, signed and public URLs,
link expiry and revocation, CORS, and content types served inline. With the app
running, it proves cross-workspace reads with two real sessions.

**Status: not released.** The code scan works from a checkout:

    node src/cli.js [dir] [--format text|json|sarif|markdown] [--fail-on high|medium|low|none]

It reads JavaScript and TypeScript, Terraform, CloudFormation and JSON policy and
CORS files, Supabase SQL migrations and Firebase storage rules. Other languages are
listed as not analysed. Findings read from code are marked suspected and say what
they depend on; confirmed means a literal setting says so. 
With the app running, `prove` checks it with two real sessions:

    REVIEW_SESSION_A='Cookie: sid=...' REVIEW_SESSION_B='Cookie: sid=...' \
      node src/cli.js prove review.prove.json

It reads with A, then tries the same as B and with no session, naming A's workspace,
listing, through revoked links and from a foreign origin. It sends only GET, HEAD and
OPTIONS unless you allow writes, reaches only the app, and never prints a session or
a file's content. The config format is in [docs/DESIGN.md](docs/DESIGN.md). The
Agent Skill and the MCP server are being built. Rules
are in [rules/](rules/).

To silence a rule, add `filelayer-review.json` to the folder you scan, with a reason
for each entry:

    { "ignore": [ { "rule": "FR-B03", "path": "public/", "reason": "marketing assets", "until": "2027-06-30" } ] }

It sends nothing anywhere: no telemetry, no network calls except to the app you
point it at, and it reads only the folder you give it.

Made by Filelayer (https://filelayer.dev). Free and open source, Apache-2.0.
