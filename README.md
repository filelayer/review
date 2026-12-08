# @filelayer/review

A free reviewer of user-file security for any app and any stack. It answers one
question: can someone read, change or delete files that are not theirs?

It looks at who can read or write whose files, buckets, signed and public URLs,
link expiry and revocation, CORS, and content types served inline. With the app
running, it proves cross-workspace reads with two real sessions.

**Status: not released.** Rules are listed in [rules/](rules/); the code scan and
the two-session proof are being built.

It sends nothing anywhere: no telemetry, no network calls except to the app you
point it at, and it reads only the folder you give it.

Made by Filelayer (https://filelayer.dev). Free and open source, Apache-2.0.
