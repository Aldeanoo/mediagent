// @vitest-environment node

import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

it("runs ESLint with the TypeScript config and rejects a debugger statement", () => {
  const args = ["run", "--silent", "lint", "--", "--stdin", "--stdin-filename", "test/lint-fixture.ts"];
  const windows = process.platform === "win32";
  const command = windows ? process.env.ComSpec ?? "cmd.exe" : "npm";
  const commandArgs = windows ? ["/d", "/c", `npm ${args.join(" ")}`] : args;
  const result = spawnSync(command, commandArgs, {
    cwd: fileURLToPath(new URL("..", import.meta.url)),
    input: "export const version: number = 1;\ndebugger;\n",
    encoding: "utf8",
    timeout: 45_000,
  });

  expect(result.error).toBeUndefined();
  expect(result.status, result.stderr).toBe(1);
  expect(result.stdout).toContain("no-debugger");
  expect(result.stdout).not.toContain("Parsing error");
}, 50_000);
