# Security policy

## Scope

This repository is the **Stillvault MCP server** — a thin client shim that invokes the
`stillvault` CLI. It holds no keys, performs no cryptography, and never sees a secret
in the clear. Vulnerabilities in *this shim* (e.g. a way to exfiltrate a secret a tool
is using, argument-injection, or a bypass of the human-approval step) are in scope
here.

The security model of Stillvault itself — vendor-blind release, the approval loop, the
threat model and what it does and does not defend against — is documented at
<https://stillvault.ai/security>. Issues with the service or the CLI are not handled in
this public repo.

## Reporting a vulnerability

Please report privately — do **not** open a public issue for a security report.

- Preferred: GitHub's [private vulnerability reporting](https://github.com/wolstapp/stillvault-mcp/security/advisories/new) on this repo.
- Or email **security@stillvault.ai**.

Include what you found, how to reproduce it, and the impact. We'll acknowledge receipt,
keep you updated, and credit you in the advisory unless you'd rather stay anonymous.

Please give us a reasonable window to fix and release before any public disclosure.
