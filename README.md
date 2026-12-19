# Test branch for the GitHub Action, 0.2.1

This branch runs the commit proposed as 0.2.1 of `filelayer/review` on GitHub and checks its result.
It shares no history with `main` and is never merged into it.

The two `bucket-policy.json` files are wrong on purpose: they let anyone read `example-bucket`, the
placeholder name used in documentation. They are deployed nowhere and belong to no product.
