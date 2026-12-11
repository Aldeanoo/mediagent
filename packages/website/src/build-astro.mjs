import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "astro";

const root = process.cwd();
await build({
  root,
  configFile: "astro.config.mjs",
  logLevel: process.argv.includes("--verbose") ? "info" : "error",
  cacheDir: "./.runtime/astro",
  vite: {
    cacheDir: resolve(root, ".runtime", "vite"),
    envDir: resolve(root, ".runtime", "env"),
    plugins: [{
      name: "mos-resolve-installed-astro",
      enforce: "pre",
      resolveId(source) {
        if (source !== "astro" && !source.startsWith("astro/")) return null;
        try {
          return fileURLToPath(import.meta.resolve(source));
        } catch {
          return null;
        }
      },
    }],
  },
});
