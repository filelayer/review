# Test branch for the GitHub Action

This branch runs `filelayer/review@v0` on GitHub and checks its result. It shares no history
with `main` and is never merged into it.

`smoke-test/bucket-policy.json` is wrong on purpose: it lets anyone read `example-bucket`, the
placeholder name used in documentation. It is deployed nowhere and belongs to no product.
