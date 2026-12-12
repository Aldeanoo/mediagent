// Preloaded with `node --import` by the import benchmark. Counts every child process the
// pipeline starts (ffprobe, ffmpeg, nvidia-smi, python...) without changing what they do.
import childProcess from "node:child_process";
import { syncBuiltinESMExports } from "node:module";
import { basename, extname } from "node:path";

const counts = new Map();
const note = (file) => {
  const name = basename(String(file)).slice(0, basename(String(file)).length - extname(String(file)).length).toLowerCase();
  counts.set(name, (counts.get(name) ?? 0) + 1);
};
for (const method of ["spawn", "execFile", "exec", "fork"]) {
  const original = childProcess[method];
  childProcess[method] = function counted(file, ...rest) {
    note(method === "fork" ? "node" : method === "exec" ? String(file).split(/\s+/)[0] : file);
    return original.call(this, file, ...rest);
  };
}
syncBuiltinESMExports();

globalThis.__mosSpawnCounts = () => Object.fromEntries([...counts.entries()].sort(([a], [b]) => a.localeCompare(b)));
