// Copies the canonical skills/ into the folders agents auto-discover.
import { cpSync, mkdirSync, readdirSync } from "node:fs";
import { join } from "node:path";
const root = new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
for (const target of [".claude/skills", ".agents/skills"]) {
  mkdirSync(join(root, target), { recursive: true });
  for (const name of readdirSync(join(root, "skills"))) cpSync(join(root, "skills", name), join(root, target, name), { recursive: true });
}
console.log("skills linked into .claude/skills and .agents/skills");
