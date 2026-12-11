// @vitest-environment node

import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

it("runs ESLint with the TypeScript config and rejects a debugger statement", () => {
  const webRoot = fileURLToPath(new URL("..", import.meta.url));
  // Use a temporary file instead of --stdin: piping stdin through cmd.exe -> npm -> npm exec
  // intermittently hangs on Windows when tests run concurrently.
  const fixtureRel = `test/.tmp-lint-fixture-${process.pid}-${randomUUID().slice(0, 8)}.ts`;
  const fixtureAbs = join(webRoot, fixtureRel);
  writeFileSync(fixtureAbs, "export const version: number = 1;\ndebugger;\n", "utf8");
  try {
    const args = ["run", "--silent", "lint", "--", fixtureRel];
    const windows = process.platform === "win32";
    const command = windows ? process.env.ComSpec ?? "cmd.exe" : "npm";
    const commandArgs = windows ? ["/d", "/c", `npm ${args.join(" ")}`] : args;
    const result = spawnSync(command, commandArgs, {
      cwd: webRoot,
      stdio: ["ignore", "pipe", "pipe"],
      encoding: "utf8",
      timeout: 90_000,
    });

    expect(result.error).toBeUndefined();
    expect(result.status, result.stderr).toBe(1);
    expect(result.stdout).toContain("no-debugger");
    expect(result.stdout).not.toContain("Parsing error");
  } finally {
    rmSync(fixtureAbs, { force: true });
  }
}, 95_000);
