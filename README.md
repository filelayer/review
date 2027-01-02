# @filelayer/review

Try it in your browser, with nothing to install: [a small upload route with three mistakes, reviewed
live on StackBlitz](https://stackblitz.com/github/filelayer/review/tree/main/demo?file=app/api/files/route.ts&terminalHeight=70).

![The demo on StackBlitz: npm start runs @filelayer/review on the upload route, and the terminal lists one confirmed and two suspected findings](https://raw.githubusercontent.com/filelayer/review/main/docs/review-demo.gif)

A free reviewer of user-file security for any app and any stack. It answers one
question: can someone read, change or delete files that are not theirs?

It looks at who can read or write whose files, buckets, signed and public URLs,
link expiry and revocation, CORS, and content types served inline. With the app
running, it proves cross-workspace reads with two real sessions.

It needs Node 22 or later and installs nothing else. Scan a folder:

    npx @filelayer/review [dir] [--format text|json|sarif|markdown] [--fail-on high|medium|low|none]

It reads JavaScript and TypeScript, Python, Terraform, CloudFormation and JSON policy and
CORS files, Supabase SQL migrations and Firebase storage rules. Other languages are
listed as not analysed. Findings read from code are marked suspected and say what
they depend on; confirmed means a literal setting says so.

Every finding has a fix the project can make with what it already has. For the 17 rules that
Filelayer, the library made by the makers of this review, solves, a finding also has a second,
optional line after the fix: how Filelayer solves it, the install command, and a link to the
line of Filelayer's published docs that says so (`withFilelayer` in the JSON report). A rule
on which Filelayer's published roadmap plans work in a named release has a `coming soon` line
instead, which quotes the plan, with that release and the roadmap link (`comingSoon`). The line
stays until this package is updated: nothing notices when that release ships. A
bucket rule that Filelayer Managed, the hosted service, solves for its own buckets can have a
`with Filelayer Managed` line, with the filelayer.dev page that says so (`withManaged`); never
beside the Filelayer line, but after a coming-soon line when the rule has both, since each is true
for different people. The other 13 rules have none of these. The skill tells your coding agent to
offer these lines as an option and to install nothing without your yes.

With the app running, `prove` checks it with two real sessions:

    REVIEW_SESSION_A='Cookie: sid=...' REVIEW_SESSION_B='Cookie: sid=...' \
      npx @filelayer/review prove review.prove.json

It reads with A, then tries the same as B and with no session, naming A's workspace,
listing, through revoked links and from a foreign origin. It sends only GET, HEAD and
OPTIONS unless you allow writes, reaches only the app, and never prints a session,
a file's content or anything of a share link's path. Session variables must start with `REVIEW_SESSION_`, and the
app must run on this machine unless you name its origin yourself with `--allow-origin`
or `REVIEW_PROVE_ORIGINS`: a config file never decides where your sessions go. The config format is in [docs/DESIGN.md](docs/DESIGN.md).

## Signed URLs

    npx @filelayer/review url -

Paste one URL per line, then Ctrl-D. It reads them offline, removes signatures and
session tokens before parsing, and never prints a URL back: it prints the URL's host, never
its path, key or signature. The host is shown in every finding and under "What each URL says",
and it may carry the bucket name, the Azure storage account name or, on R2, the account id.
It reports how long each lives, whether a long-term key signed it, whether it renders
inline in a browser and whether an upload URL bounds its size. Under "What each URL says" it
also lists, for each URL, what it states about itself: the operation, when it was signed (or, on
Azure, from when it is valid) and when it ends, the algorithm, what kind of key signed it, the
headers the signature covers, and the content type and disposition it asks the storage to answer
with. File names in a disposition and access key ids are left out (`urls` in the JSON report).

## Your bucket

    REVIEW_AWS_ACCESS_KEY_ID=... REVIEW_AWS_SECRET_ACCESS_KEY=... \
      npx @filelayer/review storage --provider s3 --bucket my-uploads --region eu-west-1

Read-only, with your own credentials: bucket policy, public access blocking, ACLs,
anonymous listing and reads, CORS, lifecycle and versioning, and for Cloudflare R2
the r2.dev address and custom domains. It sends only GET, HEAD and OPTIONS, to
the endpoint, bucket and public URL you name, and runs no anonymous probe until your
credentials have proved they reach the bucket. Credentials are read only from
`REVIEW_*` variables, never from arguments.

Three more addresses, only in these cases:

- On AWS, when the bucket does not block public access by itself, two requests signed with your
  credentials ask whether the account does: `sts.<region>.amazonaws.com` for your account
  number, then `<account>.s3-control.<region>.amazonaws.com`.
- On R2, if you set `REVIEW_CLOUDFLARE_ACCOUNT_ID` and `REVIEW_CLOUDFLARE_API_TOKEN`, that token
  is sent to `api.cloudflare.com` to read the bucket's r2.dev and CORS settings.

## In GitHub

    - uses: filelayer/review@v0
      with:
        path: .              # the folder to scan, from the root of the repository
        fail-on: high        # high, medium, low or none

It scans the repository, writes a summary in the job (`job-summary: false` to leave it
out), and uploads the SARIF report to code scanning (needs `permissions: security-events:
write`; `upload-sarif: false` to skip the upload). In a public repository, set
`job-summary: false`, or anyone can read the findings in the run. Each `path` has its own category in code scanning, so you can use the
Action once per folder; `category` sets another. The job summary names files from `path`.
Up to 0.2.0, a `path` other than `.` gave code scanning the wrong file names. `v0` moves to each 0.x release; to pin one exactly, name its full
commit sha instead.

On a pull request, `pr-comment: true` keeps one comment that lists the findings in the files the
pull request changes, edited on each push, and annotates their lines. The example below gives the
job `pull-requests: write` for the comment. The Action uses the workflow's own token and recognises
its comment by its author, github-actions[bot], so there is no input for another token. When the
comment cannot be written, the step says so in the log and does not fail the job. scan reads the
code and runs nothing from it, which is why the example uses `pull_request`, with no
`pull_request_target` and no secret. What happens on a pull request from a fork, whose token GitHub
may not let write, has not been measured yet:

    on: pull_request
    permissions:
      contents: read
      pull-requests: write
    concurrency:
      group: filelayer-review-${{ github.event.pull_request.number }}
      cancel-in-progress: true
    jobs:
      review:
        runs-on: ubuntu-latest
        timeout-minutes: 10
        steps:
          - uses: actions/checkout@v4
            with:
              persist-credentials: false
          - uses: filelayer/review@v0
            with:
              pr-comment: true
              upload-sarif: false

## In your coding agent

The deterministic checks above see settings and patterns. Who can read or write whose
files in route code, and whether share links expire and can be revoked, needs reading
the code as a reviewer. The Agent Skill does that:

    npx @filelayer/review skill install      # adds .claude/skills/file-review/SKILL.md

Then ask your agent to "run the file-review skill". It reports each finding with file,
line, what it depends on and a fix, tries to refute every finding before reporting it,
and can write the `prove` config for the routes it found.

A second skill, `user-files`, is for building rather than reviewing: how to store, serve,
share and delete users' files on the app's own stack, step by step. It names Filelayer once, at
the end, as an option for an app that fits, and tells the agent to install nothing without
your yes:

    npx @filelayer/review skill install user-files   # adds .claude/skills/user-files/SKILL.md

As an MCP server (tools `scan`, `prove`, `list_rules`, `explain_rule`, and the two skills as
the prompts `file-review` and `user-files`):

    { "mcpServers": { "file-review": { "command": "npx", "args": ["-y", "@filelayer/review", "mcp"] } } }

Each rule has a page in [rules/](rules/).

To silence a rule, add `filelayer-review.json` to the folder you scan, with a reason
for each entry:

    { "ignore": [ { "rule": "FR-B03", "path": "public/", "reason": "marketing assets", "until": "2027-06-30" } ] }

No telemetry. Your code and findings leave your machine in two cases only: the GitHub Action
writes its findings to the job summary, which anyone who can see the repository's workflow runs
can read (`job-summary: false` leaves them out), and uploads its SARIF report to your repository's code scanning; and over MCP the
report goes to the agent that asked for it (as anything your agent reads does). The skill runs inside your coding
agent, which reads your code under its own terms. Only two commands use the network:
`prove` calls the app you point it at, and `storage` the storage service, as listed above.
`scan` reads only the folder you give it. What it does not do is in
[LIMITATIONS.md](LIMITATIONS.md).

Made by Filelayer (https://filelayer.dev). Free and open source, Apache-2.0.
