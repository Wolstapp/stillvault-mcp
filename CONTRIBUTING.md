# Contributing

Thanks for your interest. This is a small, deliberately-thin shim over the `stillvault`
CLI, so contributions tend to be focused: bug fixes, clearer tool descriptions, broader
client/runtime compatibility, and onboarding improvements.

## Before you start

- For anything beyond a small fix, open an issue first so we can agree the approach.
- Security issues: **do not** open a public issue — see [SECURITY.md](SECURITY.md).
- Keep the shim a shim. It must not hold secrets, perform cryptography, or talk to the
  broker directly — all of that belongs in the CLI. Changes that move secret-handling
  into this server will be declined.

## Developing

```sh
npm install
npm run build      # type-check + compile to dist/
npm start          # serve over stdio
```

Integration testing needs the `stillvault` CLI installed and an enrolled agent (see the
README). Without it, the tools return a clear install hint, which is enough to test the
shim's own behaviour.

## Pull requests

- Keep changes small and focused; one concern per PR.
- Match the existing style (TypeScript, strict mode, no new dependencies without a
  good reason).
- Update the README if you change a tool's name, inputs, or behaviour.
- CI must pass (build + type-check).

## Developer Certificate of Origin (DCO)

Contributions are accepted under the project's [Apache 2.0 licence](LICENSE). We use the
[DCO](https://developercertificate.org/): sign off each commit to certify you wrote the
change or have the right to submit it under that licence.

```sh
git commit -s -m "your message"
```

This adds a `Signed-off-by:` line to the commit message. PRs whose commits aren't signed
off will be asked to amend.
