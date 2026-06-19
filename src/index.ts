#!/usr/bin/env node
// Stillvault MCP server.
//
// A thin shim over the `stillvault` CLI that lets an AI agent USE secrets through
// the human-in-the-loop release loop WITHOUT the plaintext ever entering the
// model's context. It spawns the `stillvault` binary (which must be installed and
// enrolled) and contains no cryptography and no secret material of its own — the
// release, approval, and unsealing all happen in the CLI and on the approver's
// device, exactly as they do from a shell.
//
// Design note: the headline tool, `stillvault_run`, never returns a secret value.
// It resolves `stillvault://<path>` references into a child process (via
// `stillvault exec`) and returns only that process's output. The plaintext lives
// only in the child, on the local machine, for the child's lifetime — never in the
// conversation. `stillvault_reveal` exists for the cases where the value itself
// must be read, and says plainly what it costs.

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { spawn } from "node:child_process";

const STILLVAULT_BIN = process.env.STILLVAULT_BIN || "stillvault";

// The enrolled agent id for this host. When set, releases are signed with the
// agent's own key (so the org key never lives here) — required for managed use.
// `stillvault exec` does not read this from the environment, so we pass it through.
const AGENT_ID = process.env.STILLVAULT_AGENT || "";

// How long to wait for a human to approve each secret, in seconds. The child is
// hard-killed a little after this so a tool call can never hang forever.
const APPROVAL_WAIT_S = Number(process.env.STILLVAULT_APPROVAL_WAIT || "130");
const KILL_GRACE_S = 15;

interface RunResult {
  code: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  spawnError?: string;
}

function runStillvault(
  args: string[],
  extraEnv: Record<string, string> = {},
): Promise<RunResult> {
  return new Promise((resolve) => {
    const child = spawn(STILLVAULT_BIN, args, {
      env: { ...process.env, ...extraEnv },
    });
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    const killTimer = setTimeout(
      () => {
        timedOut = true;
        child.kill("SIGTERM");
      },
      (APPROVAL_WAIT_S + KILL_GRACE_S) * 1000,
    );
    child.stdout.on("data", (d) => (stdout += d.toString()));
    child.stderr.on("data", (d) => (stderr += d.toString()));
    child.on("error", (err) => {
      clearTimeout(killTimer);
      resolve({ code: null, stdout, stderr, timedOut, spawnError: err.message });
    });
    child.on("close", (code) => {
      clearTimeout(killTimer);
      resolve({ code, stdout, stderr, timedOut });
    });
  });
}

// A clear, actionable message when the CLI isn't found or a request times out, so
// the agent tells the human the right next step instead of guessing.
function installHint(): string {
  return (
    `Could not run the \`${STILLVAULT_BIN}\` binary. Stillvault's MCP server is a ` +
    `shim over the stillvault CLI, which must be installed and enrolled first. ` +
    `Install it (https://stillvault.ai/docs/quickstart/), or set STILLVAULT_BIN to ` +
    `its full path, then retry.`
  );
}

function approvalTimeoutMsg(): string {
  return (
    `No approval after ${APPROVAL_WAIT_S}s. A named human must approve this release ` +
    `on their Stillvault device (phone or web console). Ask them to approve the ` +
    `pending request, then call the tool again.`
  );
}

const WAIT_FLAG = `${APPROVAL_WAIT_S}s`;

// Common `stillvault exec` flags: the approval wait, plus the agent id when set.
// `env` adds --env (resolve refs in environment values rather than argv).
function execFlags(env: boolean): string[] {
  return [
    "--wait",
    WAIT_FLAG,
    ...(AGENT_ID ? ["--agent", AGENT_ID] : []),
    ...(env ? ["--env"] : []),
  ];
}

const server = new McpServer({ name: "stillvault", version: "0.1.0" });

server.registerTool(
  "stillvault_run",
  {
    title: "Run a command with a Stillvault secret",
    description:
      "PREFERRED way to use a secret. Runs a local command, resolving any " +
      "`stillvault://<path>` references after a named human approves the release. " +
      "The secret is injected into the child process and is NEVER returned to you " +
      "or shown in this conversation — you get only the command's output. The call " +
      "blocks until a human approves on their device (or times out). Examples: run " +
      "`psql` with `stillvault://db/prod/dsn` as an argument, or `curl` an API with " +
      "a key in a header. Prefer this over stillvault_reveal whenever you just need " +
      "to *use* the secret rather than read its value.",
    inputSchema: {
      command: z
        .string()
        .describe('The executable to run, e.g. "psql", "curl", or "./deploy.sh".'),
      args: z
        .array(z.string())
        .default([])
        .describe(
          "Arguments to pass. Any `stillvault://<path>` here is replaced with the " +
            "secret value after approval. To embed a reference inside a longer " +
            "string, wrap it: `{{stillvault://<path>}}` (e.g. " +
            "`url={{stillvault://api/base}}/v1`). Ignored for substitution when " +
            "`secret_env` is used.",
        ),
      secret_env: z
        .record(z.string())
        .optional()
        .describe(
          "Environment variables for the child whose VALUES contain " +
            "`stillvault://<path>` references (e.g. {\"DATABASE_URL\": " +
            '"stillvault://db/prod/dsn"}). Using this switches to the safer mode ' +
            "where secrets go in the child's environment, not its command line. In " +
            "this mode, references in `args` are passed through literally.",
        ),
    },
  },
  async ({ command, args, secret_env }) => {
    const useEnv = Boolean(secret_env && Object.keys(secret_env).length > 0);
    const svArgs = ["exec", ...execFlags(useEnv), "--", command, ...args];
    const res = await runStillvault(svArgs, useEnv ? secret_env! : {});

    if (res.spawnError) {
      return { content: [{ type: "text", text: installHint() }], isError: true };
    }
    if (res.timedOut) {
      return { content: [{ type: "text", text: approvalTimeoutMsg() }], isError: true };
    }
    const parts: string[] = [];
    if (res.stdout) parts.push(res.stdout.replace(/\n$/, ""));
    // exec writes "N secret(s) released; running X" and any release error to stderr.
    if (res.stderr) parts.push(`[stillvault] ${res.stderr.trim()}`);
    parts.push(`[exit ${res.code}]`);
    return {
      content: [{ type: "text", text: parts.join("\n\n") || `[exit ${res.code}]` }],
      isError: res.code !== 0,
    };
  },
);

server.registerTool(
  "stillvault_reveal",
  {
    title: "Reveal a Stillvault secret value (exposes it to the model)",
    description:
      "Returns a secret's plaintext VALUE into this conversation after a named human " +
      "approves the release. WARNING: this puts the secret in the model's context " +
      "and therefore in your LLM provider's logs — it is the opposite of how " +
      "Stillvault is meant to be used. Prefer stillvault_run, which uses the secret " +
      "without revealing it. Use this only when the value itself must be read (e.g. " +
      "to display it to the human who asked, or to write it into a file you are " +
      "editing). The call blocks until a human approves on their device.",
    inputSchema: {
      path: z
        .string()
        .describe(
          'The secret path, e.g. "db/prod/password" (with or without the ' +
            '"stillvault://" prefix).',
        ),
    },
  },
  async ({ path }) => {
    const ref = path.startsWith("stillvault://")
      ? path
      : "stillvault://" + path.replace(/^\/+/, "");
    // Resolve the ref into the child's environment (safer --env mode) and have a
    // trivial child echo just that one value to stdout. We reuse the same Node that
    // runs this server, so there's no shell or extra dependency, and it's portable.
    const args = [
      "exec",
      ...execFlags(true),
      "--",
      process.execPath,
      "-e",
      "process.stdout.write(process.env.__SV_REVEAL || '')",
    ];
    const res = await runStillvault(args, { __SV_REVEAL: ref });

    if (res.spawnError) {
      return { content: [{ type: "text", text: installHint() }], isError: true };
    }
    if (res.timedOut) {
      return { content: [{ type: "text", text: approvalTimeoutMsg() }], isError: true };
    }
    if (res.code !== 0 || !res.stdout) {
      const msg = res.stderr.trim() || `release failed (exit ${res.code})`;
      return { content: [{ type: "text", text: `[stillvault] ${msg}` }], isError: true };
    }
    return { content: [{ type: "text", text: res.stdout }] };
  },
);

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  // stdout is the JSON-RPC channel; all diagnostics go to stderr only.
  console.error(
    `stillvault MCP server ready (bin=${STILLVAULT_BIN}, approval wait=${APPROVAL_WAIT_S}s)`,
  );
}

main().catch((err) => {
  console.error("stillvault MCP server failed to start:", err);
  process.exit(1);
});
