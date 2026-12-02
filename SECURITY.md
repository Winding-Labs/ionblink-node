# Security

## Report a vulnerability

Please report security problems privately, not in a public issue:

- On GitHub: the repository's Security tab, then "Report a vulnerability" (private vulnerability reporting).
- Or email security@ionblink.com.

Tell us what you found, how to reproduce it, and what it lets someone do. We aim to reply within three working days,
keep you posted while we fix it, and credit you in the release notes unless you'd rather stay anonymous.

## Disclosure

- We confirm the problem (or explain why it isn't one) within 10 working days of your report.
- We aim to ship a fix within 30 days for a critical or high problem and 90 days for the rest, and tell you the date.
- Please keep it private until the fix is released, or for 90 days from your report, whichever comes first. If we need
  longer, we ask you and explain why.
- When the fix is out we publish a GitHub security advisory (with a CVE when it qualifies) and a line in the CHANGELOG.
- Please test only against your own IonBlink account and servers, don't access other people's data, and don't
  degrade the service for others.

## Supported versions

| Version | Supported |
|---|---|
| 0.1.x | Yes |

Before 1.0, only the latest minor version gets security fixes.

## Scope

In scope:

- Handling of the secret key: the key showing up in logs, errors, messages, request URLs or anywhere besides the
  `Authorization` header of requests to the configured `host`.
- The SDK sending data anywhere other than the configured `host`, or sending data the app didn't pass it.
- Injection: input to `event`, `identify`, `set` or `whoFrom` that changes the request (headers, URL, other fields) or
  runs code.
- The published package: contents that differ from this repository, or anything that runs on install.

Out of scope: the IonBlink API and app themselves (report those to the same address), and problems that need an
attacker who already controls your server or your environment variables.

## How releases are protected

`ionblink-node` is published from GitHub Actions with npm trusted publishing (OIDC, no stored token) and npm
provenance, so each version on npm from 0.1.1 on links to the commit and workflow that built it (0.1.0 was published
by hand). A release runs only from a `v<version>` tag on a commit in `main`, on GitHub-hosted runners, without install
scripts; the job that holds the npm token only downloads the packed tarball and publishes it. The package has no runtime
dependencies and nothing in it runs on install.
