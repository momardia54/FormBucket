# Security policy

## Reporting a vulnerability

Please do not open a public issue for a security problem. Use GitHub's private reporting instead: **Security > Report a vulnerability** on this repository. Include the version, what an attacker can do, and the steps to reproduce.

You get an answer within 7 days. Once a fix is released, the report is credited in the changelog unless you prefer otherwise.

## Supported versions

FormBucket is before 1.0. Only the latest release gets security fixes. Upgrading is a normal deploy: the database migrates itself.

## Scope

In scope: the Worker in this repository (public form endpoints, pull API, webhooks, dashboard, login and sessions, migrations).

Out of scope: your Cloudflare account settings, the strength of the admin password you choose, and the documentation website (the separate FormBucket-docs repository).

The security model, and the limits we know about, are written down in the [security documentation](docs/security.md).
