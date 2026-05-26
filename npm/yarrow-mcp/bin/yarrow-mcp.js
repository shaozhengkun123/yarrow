#!/usr/bin/env node
/**
 * @shaozhengkun/yarrow-mcp
 *
 * Stdio MCP bridge to the Yarrow I-Ching oracle.
 *
 * For clients that only speak stdio MCP (Codex CLI, Hermes, older Claude
 * Desktop): this exec's `mcp-remote` pointed at the public Yarrow HTTP MCP
 * endpoint, so users don't need to remember the URL or the flags.
 *
 * Usage:
 *   npx @shaozhengkun/yarrow-mcp           # uses default endpoint
 *   YARROW_MCP_URL=<custom> npx ...        # override (self-host)
 */
import { spawn } from "node:child_process";
import { createRequire } from "node:module";

const DEFAULT_URL = "https://yarrow-oracle.shaozhengkun.workers.dev/mcp";
const url = process.env.YARROW_MCP_URL || DEFAULT_URL;

const require = createRequire(import.meta.url);
let mcpRemoteBin;
try {
  mcpRemoteBin = require.resolve("mcp-remote/dist/proxy.js");
} catch {
  // Fall back to running `mcp-remote` via the local node_modules .bin if the
  // resolve above didn't find the proxy entrypoint (different versions ship
  // different layouts).
  mcpRemoteBin = null;
}

const args = mcpRemoteBin ? [mcpRemoteBin, url] : [url];
const cmd = mcpRemoteBin ? process.execPath : "mcp-remote";

const child = spawn(cmd, args, {
  stdio: "inherit",
  env: process.env,
});

child.on("exit", (code, signal) => {
  if (signal) process.kill(process.pid, signal);
  else process.exit(code ?? 0);
});

for (const sig of ["SIGINT", "SIGTERM"]) {
  process.on(sig, () => child.kill(sig));
}
