# Changelog

@filelayer/review is a free reviewer of user-file security for any app and any stack: who can
read or write whose files, buckets, signed and public URLs, link expiry and revocation, CORS and
content types served inline. Made by Filelayer, Apache-2.0.

## 0.2.0

The first version on npm. 0.1.0 was prepared and never published: in an ordinary Supabase migration
its `scan` could report nothing for a storage policy that lets any signed-in user read every file
(FR-B05, below). This repository's `main` carried that fault too, as version `0.0.0-dev`. If you ran
`scan` from it over Supabase SQL, run it again with this version.

What is new since 0.1.0:

- `scan` reads Python: eleven more detectors for boto3 presigned URLs and posts (FR-U01, FR-U03),
  boto3 public ACLs and django-storages settings (FR-B03), and Django, FastAPI and Starlette serving
  files inline (FR-T01). What it does not read in Python is in LIMITATIONS.md.
- `url` reads Google Cloud Storage (V4 and V2 signing) and Azure SAS URLs: lifetime (FR-U01),
  HMAC keys and SAS signed with the account key (FR-U05), V2 signing (FR-U06, now worded for both
  S3 and Google Cloud Storage), uploads a SAS cannot bound (FR-U03) and inline types (FR-T01).
- FR-U04 carries a note saying whether the project signs its downloads as attachments or without
  asking for one, and where, or that scan cannot tell. Generated and minified Python files are
  skipped and named too.
- A file written to make `scan` slow no longer can: searches that grew with the square of the file now
  read it once. Where calls or blocks are nested or unclosed beyond any real file, `scan` stops there
  and lists the file and line as not checked.
- FR-B05 reads each storage policy on its own. Before, in an ordinary Supabase migration, a policy on
  another table that checked the user hid an open policy on `storage.objects` after it, and `scan`
  reported nothing.
- FR-B04 and FR-B05 read Supabase SQL with quoted names (`"storage"."objects"`), as `supabase db diff`
  and `supabase db dump` write it, and a last statement without its semicolon.
- FR-C01 in YAML names the right line after a blank line, and deeply nested JSON no longer stops `scan`.

## 0.1.0 (never published)

Not on npm and never tagged. Everything in it is in 0.2.0.

- `scan`: 25 static detectors over JavaScript and TypeScript, Terraform, CloudFormation, JSON
  policies and CORS, Supabase SQL and Firebase storage rules. Text, JSON, SARIF and Markdown.
  Silencing with a required reason.
- `prove`: two real sessions against the running app. Read-only by default; sessions only from
  `REVIEW_SESSION_*` variables; only this machine or an origin you name.
- `storage`: read-only checks of your own S3, R2 or S3-compatible bucket (ported from the Filelayer
  audit tool), with credentials only from `REVIEW_*` variables and requests only to what you name.
  Rules FR-B06 (anyone can list), FR-B07 (incomplete multipart uploads kept), FR-B08 (deleted files
  kept as old versions).
- `url -`: signed URLs pasted on standard input, read offline with signatures removed first.
- Agent Skill `file-review` (`skill install`, `skill print`) and an MCP server over stdio (`mcp`).
- GitHub Action (`action.yml`): scan, upload SARIF to code scanning, summary in the job.
- From the first cold measurement (40 projects, none seen by the builder): generated and minified
  code is skipped and listed as not checked (it raised every FR-L03, all false, in projects with a
  generated Prisma client); FR-L03 reads only the value assigned to the name; a storage policy that
  relies on a function of the project is listed as not checked instead of raising FR-B05.
