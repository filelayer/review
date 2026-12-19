# Changelog

@filelayer/review is a free reviewer of user-file security for any app and any stack: who can
read or write whose files, buckets, signed and public URLs, link expiry and revocation, CORS and
content types served inline. Made by Filelayer, Apache-2.0.

## 0.2.1

- FR-B05 reports more conditions that only ask for someone signed in: the role in the token or in
  `current_setting` compared with `authenticated`, `auth.uid()::text is not null`, and
  `coalesce(auth.uid()::text, '') <> ''`.
- FR-B05 lists as not checked, and no longer reports, a policy for a database role of the project
  (`to manager`) and one for a fixed file name.
- FR-A04, FR-C02, FR-T01 and FR-U04 no longer report a function in JavaScript when every place in
  the file that calls or wraps it has the check, nor a class whose decorator has it. If that
  function is exported, it is listed as not checked: another file may call it without the check.
  FR-A04, FR-T01 and FR-U04 also read Fastify's `addHook`.
- A bucket policy that names everyone (`*`), written as escaped text in JSON or Terraform, is listed
  as not checked.
- `image/*` and other file types in JSX text no longer hide the code after them. The cases left are in
  LIMITATIONS.md.

## 0.2.0

First release on npm.

If you ran `scan` from this repository before this release, run it again. It said
nothing about these, among others:

- A policy on `storage.objects` open to everyone, after a policy on another table that checked the
  user.
- Supabase SQL with quoted names, as `supabase db diff` and `supabase db dump` write it.
- SQL after a `/*` inside a text, such as `'image/*'`, up to the next `*/`.
- A policy on `storage.objects` that asks only for someone signed in (`auth.uid() is not null`).
- A bucket policy that lets anyone read, next to a statement with a `Deny` or a `Condition`, such as
  the usual one that refuses requests without TLS.
- A route without a check, when another route of the same file had one (FR-A04, FR-C02, FR-T01,
  FR-U04).
- In YAML, a CORS rule open to every origin, next to a rule that lists its origins (FR-C01).

<!-- -->

- `scan`: 36 static detectors over JavaScript and TypeScript, Python, Terraform, CloudFormation, JSON
  policies and CORS, Supabase SQL and Firebase storage rules. Text, JSON, SARIF and Markdown.
  Silencing with a required reason.
  - Python: boto3 presigned URLs and posts (FR-U01, FR-U03), boto3 public ACLs and django-storages
    settings (FR-B03), and Django, FastAPI and Starlette serving files inline (FR-T01). What it does
    not read in Python is in LIMITATIONS.md.
  - Supabase SQL: policies on `storage.objects` (FR-B05) and buckets made public (FR-B04), in
    migrations written by hand or by `supabase db diff` and `supabase db dump`. A statement about
    storage that scan cannot decide is listed as not checked, with the reason.
  - FR-U04 carries a note saying whether the project signs its downloads as attachments or without
    asking for one, and where, or that scan cannot tell.
  - Generated and minified code is skipped and named in the report.
  - Each bucket policy statement is judged by itself (FR-B01), and a check in one route does not
    speak for another route of the same file (FR-A04, FR-C02, FR-T01, FR-U04).
  - Where calls or blocks are nested or unclosed thousands of times, `scan` stops there and lists
    the file and line as not checked.
- `prove`: two real sessions against the running app. Read-only by default; sessions only from
  `REVIEW_SESSION_*` variables; only this machine or an origin you name.
- `storage`: read-only checks of your own S3, R2 or S3-compatible bucket, with credentials only from
  `REVIEW_*` variables. The README lists every address it calls. Rules FR-B06 (anyone can list),
  FR-B07 (incomplete multipart uploads kept) and FR-B08 (deleted files kept as old versions) come
  only from it.
- `url -`: signed URLs pasted on standard input, read offline with signatures removed first. S3,
  Cloudflare R2, Supabase Storage, Google Cloud Storage and Azure SAS.
- Agent Skill `file-review` (`skill install`, `skill print`) and an MCP server over stdio (`mcp`).
- GitHub Action (`action.yml`): scan, upload SARIF to code scanning, summary in the job.
