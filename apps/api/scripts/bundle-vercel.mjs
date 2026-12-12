// Bundles the serverless API (src/vercel.ts plus the @mos/* workspace packages,
// which ship TypeScript sources) into dist/vercel.mjs for the Vercel function.
import { build } from "esbuild";
import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));

await build({
  absWorkingDir: root,
  entryPoints: ["src/vercel.ts"],
  outfile: "dist/vercel.mjs",
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node24",
  sourcemap: "linked",
  // Optional modules loaded lazily: pg native driver, unzipper S3 source.
  external: ["pg-native", "@aws-sdk/client-s3"],
  // Some CommonJS dependencies call require(); give the ESM bundle one.
  banner: {
    js: 'import { createRequire as __mosCreateRequire } from "node:module"; const require = __mosCreateRequire(import.meta.url);',
  },
  logLevel: "warning",
});
// Vercel requires a non-empty static output directory once a buildCommand is set.
const publicDir = new URL("../dist/public/", import.meta.url);
mkdirSync(publicDir, { recursive: true });
writeFileSync(new URL("robots.txt", publicDir), "User-agent: *\nDisallow: /\n");
console.log("dist/vercel.mjs listo");
