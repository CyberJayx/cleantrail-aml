# Security Policy

## Scope and authorised use

CleanTrail is a defensive, offline detection pack. It analyses cloud
audit-log JSON (AWS CloudTrail, Azure Activity Log, GCP audit logs) that the
operator supplies. It makes no cloud API calls, performs no network or
active scanning, handles no credentials, and changes nothing in any cloud
account.

Use it only on logs from accounts you own or are authorised to review.
Findings are triage signals, not proof of compromise, and the bundled
samples are synthetic (see the README's "Sample data honesty" section).

## Handling log data

Audit logs can contain sensitive identifiers (account IDs, IPs, principal
names, resource names). Treat exports accordingly:

- The static UI runs entirely in your browser; pasted data is not uploaded
  anywhere by this project. It is rendered with `textContent` only, so
  hostile strings inside log records are displayed, never executed.
- Do not paste secrets, access keys, session tokens or passwords into the
  UI or into issues. Redact before sharing findings publicly.
- If you fork or host the UI, serve it over HTTPS and keep the no-CDN,
  no-third-party-script property intact.

## Reporting a vulnerability

If you find a security issue in CleanTrail itself (for example an XSS
path in the UI or a parser denial-of-service), please open a GitHub issue
with a minimal, redacted reproduction — or, for anything sensitive, use
GitHub's private vulnerability reporting on the repository if enabled.
Please do not include real cloud credentials or unredacted production logs
in a report.

Maintainer: Cyberjay.

## Supported versions

Only the latest release on the default branch is supported. The project has
zero runtime dependencies, which keeps its supply-chain surface small; CI
runs the test suite on Node 20 and 22.
