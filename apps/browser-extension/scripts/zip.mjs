import { readdir, readFile, writeFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { zipSync } from "fflate";

const dist = new URL("../dist/", import.meta.url);
const entries = await readdir(dist, { recursive: true, withFileTypes: true });
const files = Object.fromEntries(await Promise.all(
  entries.filter((entry) => entry.isFile()).map(async (entry) => {
    const source = join(entry.parentPath, entry.name);
    const path = relative(fileURLToPath(dist), source).replaceAll("\\", "/");
    return [path, [await readFile(source), { mtime: new Date(2020, 0, 1) }]];
  }),
));
await writeFile(new URL("../marketing-os-browser-extension.zip", import.meta.url), zipSync(files, { level: 9 }));
