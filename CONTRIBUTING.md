# Contributing

Thanks for helping. Bug reports, fixes and documentation improvements are all welcome.

## Before you start

- For anything larger than a small fix, open an issue first so we can agree on the approach.
- FormBucket is a single-admin form backend on purpose. Email notifications, file uploads and multi-user accounts are out of scope.
- Security problems: see [SECURITY.md](SECURITY.md), not a public issue.

## Working on the code

Use Node 22.

```bash
cp .dev.vars.example .dev.vars   # a throwaway admin login for local use
npm install
npm run dev                      # http://localhost:5173
npm run check                    # typecheck and unit tests
npm run test:e2e                 # end-to-end tests against a local Worker
```

The code map, the branch model and the release steps are in the [development guide](https://github.com/momardia54/FormBucket-docs/blob/main/docs/local-development.md).

## Pull requests

- Open them against `develop`, never `main`.
- Keep each one to one change, with a test: unit tests for logic in `app/lib/` and `app/server/`, the end-to-end suite for behaviour across requests.
- Update the matching guide in `docs/` (relative links to other `.md` files, so it reads well on GitHub) and add a line to `CHANGELOG.md`. If you change the database, add a new migration (never edit an applied one; additive changes only).
- CI must pass: typecheck, unit tests and end-to-end tests.
- The documentation website lives in [FormBucket-docs](https://github.com/momardia54/FormBucket-docs) and copies the guides from here; pages such as getting started and deployment are edited there.
- Match the surrounding style: two spaces, no semicolons, double quotes, short comments that explain why.
