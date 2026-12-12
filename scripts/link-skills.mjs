// Single source of truth: skills/ is the only versioned copy of the agent skills.
// This script regenerates the folders agents auto-discover (.claude/skills for
// Claude Code, .agents/skills for Codex/Antigravity). Both are gitignored and are
// rebuilt on every `pnpm install` (postinstall) or with `pnpm skills`.
// Never edit the generated copies: change skills/<name>/SKILL.md and re-run.
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const source = join(root, "skills");
const skills = readdirSync(source).filter((name) => statSync(join(source, name)).isDirectory());

for (const target of [".claude/skills", ".agents/skills"]) {
  const dir = join(root, target);
  if (existsSync(dir)) rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  for (const name of skills) cpSync(join(source, name), join(dir, name), { recursive: true });
}

console.log(`${skills.length} skills copiadas de skills/ a .claude/skills y .agents/skills`);
