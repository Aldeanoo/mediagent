import { execFileSync } from "node:child_process";
import { readFileSync, statSync } from "node:fs";
import { dirname, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const markdown = execFileSync(
  "git",
  ["ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", "*.md"],
  { cwd: root, encoding: "utf8" },
).split("\0").filter(Boolean);

const read = (file) => readFileSync(file, "utf8");
const outside = (path) => path === ".." || path.startsWith(".." + sep);
const visible = (source) => source.replace(
  /^ {0,3}(\x60{3,}|~{3,})[^\r\n]*\r?\n[\s\S]*?^ {0,3}\1[\x60~]*[ \t]*\r?$/gm,
  (block) => block.replace(/[^\r\n]/g, " "),
);

function anchors(file) {
  const result = new Set();
  const source = visible(read(file));
  for (const match of source.matchAll(/<a\s+(?:name|id)=["']([^"']+)["']/gi)) result.add(match[1]);
  const headings = /^\s{0,3}#{1,6}\s+(.+?)\s*#*\s*$|^([^\r\n]+)\r?\n {0,3}(?:=+|-+)[ \t]*\r?$/gm;
  for (const match of source.matchAll(headings)) {
    const title = match[1] ?? match[2];
    const slug = title.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").replace(/<[^>]+>/g, "")
      .trim().toLowerCase().replace(/[^\p{L}\p{N}\p{M} _-]/gu, "").replace(/ /g, "-");
    let id = slug;
    for (let count = 1; result.has(id); count++) id = slug + "-" + count;
    result.add(id);
  }
  return result;
}

let count = 0;
const errors = [];
for (const name of new Set(markdown)) {
  const file = resolve(root, name);
  const source = visible(read(file));
  const links = /\[[^\]\r\n]*\]\(\s*(?:<([^>\r\n]+)>|([^\s)]+))|^ {0,3}\[[^\]\r\n]+\]:\s*(?:<([^>\r\n]+)>|(\S+))/gm;
  for (const match of source.matchAll(links)) {
    const link = match.slice(1).find((part) => part !== undefined);
    if (/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(link)) continue;
    count++;
    try {
      const [path, fragment] = link.split("#", 2);
      const target = path ? resolve(dirname(file), decodeURIComponent(path.split("?")[0])) : file;
      if (outside(relative(root, target))) throw new Error("fuera del repositorio");
      const entry = statSync(target, { throwIfNoEntry: false });
      if (!entry) throw new Error("ruta inexistente");
      if (fragment && target.toLowerCase().endsWith(".md") && !anchors(target).has(decodeURIComponent(fragment))) {
        throw new Error("ancla inexistente");
      }
    } catch (error) {
      const line = source.slice(0, match.index).split("\n").length;
      errors.push(name + ":" + line + " " + link + " (" + error.message + ")");
    }
  }
}

if (errors.length) {
  console.error(errors.join("\n"));
  process.exitCode = 1;
} else {
  console.log(count + " enlaces relativos válidos en " + new Set(markdown).size + " archivos Markdown.");
}
