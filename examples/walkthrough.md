# Reference integration — a worked example

A from-scratch run showing the human-in-the-loop, no-secret-in-context flow end to
end. Assumes the `stillvault` CLI is installed and an agent (`claude-prod`) is
enrolled and admitted (see the README).

## Scenario: an agent runs a prod DB query without ever seeing the password

A secret `db/prod/dsn` holds a Postgres connection string. We want Claude to run a
read-only query against prod, with a human approving, and without the DSN ever
landing in the conversation.

### What the agent does

The agent calls `stillvault_run`:

```json
{
  "command": "psql",
  "args": ["stillvault://db/prod/dsn", "-c", "select count(*) from orders"]
}
```

### What happens

1. The MCP server runs `stillvault exec --wait 130s --agent claude-prod -- psql stillvault://db/prod/dsn -c "select count(*) from orders"`.
2. `stillvault` raises a release request bound to your org identity and pushes it to
   the enrolled approver(s).
3. **A human approves on their phone or the web console**, behind a biometric. The
   prompt shows which secret, which process (`psql`), which host, and when.
4. `stillvault` substitutes the DSN into the `psql` argument, runs it, and the query
   executes. The DSN is wiped when `psql` exits.
5. The agent receives only:

   ```
    count
   -------
    14823
   (1 row)

   [stillvault] stillvault: 1 secret(s) released; running psql
   [exit 0]
   ```

The connection string never appeared in the conversation. The model saw the *result*,
not the credential.

### Safer variant — keep the secret out of argv

Putting a secret in a command's arguments means it's briefly visible in
`/proc/<pid>/cmdline`. Use `secret_env` to inject it via the environment instead:

```json
{
  "command": "psql",
  "args": ["-c", "select count(*) from orders"],
  "secret_env": { "PGURL": "stillvault://db/prod/dsn" }
}
```

(`psql` reads `PGURL`-style env; most tools and SDKs take their secrets from the
environment, which is the cleaner path.)

### When the value really is needed

If the human asks the agent to *show* them a value, or the agent must write a key into
a config file it's editing, `stillvault_reveal`:

```json
{ "path": "api/stripe/restricted-key" }
```

returns the plaintext after approval — and surfaces it into the conversation. Use it
deliberately; `stillvault_run` is almost always the right tool.

## If approval doesn't come

The tool blocks until someone approves or `STILLVAULT_APPROVAL_WAIT` (default 130s)
elapses. On timeout the agent is told to ask the human to approve the pending request
and retry — it can't release anything on its own.
