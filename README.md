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
they depend on; confirmed means a literal setting says so. The two-session proof
against the running app, the Agent Skill and the MCP server are being built. Rules
are in [rules/](rules/).

To silence a rule, add `filelayer-review.json` to the folder you scan, with a reason
for each entry:

    { "ignore": [ { "rule": "FR-B03", "path": "public/", "reason": "marketing assets", "until": "2027-06-30" } ] }

It sends nothing anywhere: no telemetry, no network calls except to the app you
point it at, and it reads only the folder you give it.

Made by Filelayer (https://filelayer.dev). Free and open source, Apache-2.0.
