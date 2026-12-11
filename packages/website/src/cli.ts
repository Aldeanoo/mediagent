import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { generateSite } from "./generator.ts";
import { previewSite } from "./preview.ts";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");

function defaultWorkspacesDir(): string {
  if (process.env.MOS_WORKSPACES_DIR) return resolve(process.env.MOS_WORKSPACES_DIR);
  const cwdCandidate = resolve("./workspaces");
  if (existsSync(cwdCandidate)) return cwdCandidate;
  return resolve(REPO_ROOT, "workspaces");
}

function parseArgs(argv: string[]): { command: string; positional: string[]; flags: Record<string, string | boolean> } {
  const [command = "help", ...rest] = argv;
  const positional: string[] = [];
  const flags: Record<string, string | boolean> = {};
  for (let i = 0; i < rest.length; i++) {
    const token = rest[i]!;
    if (token.startsWith("--")) {
      const key = token.slice(2);
      const next = rest[i + 1];
      if (next && !next.startsWith("--")) {
        flags[key] = next;
        i++;
      } else {
        flags[key] = true;
      }
    } else {
      positional.push(token);
    }
  }
  return { command, positional, flags };
}

async function main(): Promise<void> {
  const { command, positional, flags } = parseArgs(process.argv.slice(2));

  if (command === "generate") {
    const businessSlug = String(flags.slug ?? positional[0] ?? "");
    if (!businessSlug) {
      console.error("Uso: pnpm --filter @mos/website cli generate <negocio> [--workspaces ./workspaces] [--out ./workspaces/<negocio>/website/<proyecto>] [--serve]");
      process.exit(1);
    }
    const workspaceDir = typeof flags.workspaces === "string" ? resolve(flags.workspaces) : defaultWorkspacesDir();
    const outDir = typeof flags.out === "string" ? resolve(flags.out) : undefined;
    const siteUrl = typeof flags.siteUrl === "string" ? flags.siteUrl : undefined;
    const result = await generateSite({
      workspaceDir,
      businessSlug,
      outDir,
      options: {
        siteUrl,
        verbose: Boolean(flags.verbose),
      },
    });
    console.log(
      JSON.stringify(
        {
          projectDir: result.projectDir,
          distDir: result.distDir,
          pages: result.pages,
          sizeBytes: result.sizeBytes,
          warnings: result.warnings,
        },
        null,
        2,
      ),
    );
    if (flags.serve) {
      const port = typeof flags.port === "string" ? Number(flags.port) : 4321;
      const handle = await previewSite({ distDir: result.distDir, port });
      console.log(`Vista previa en ${handle.url} (Ctrl+C para cerrar)`);
      process.on("SIGINT", async () => {
        await handle.close();
        process.exit(0);
      });
    }
    return;
  }

  if (command === "preview") {
    const distPath = flags.dist ?? positional[0];
    if (typeof distPath !== "string" || !distPath) {
      console.error("Uso: pnpm --filter @mos/website cli preview <directorio-dist> [--port 4321]");
      process.exit(1);
    }
    const distDir = resolve(distPath);
    const port = typeof flags.port === "string" ? Number(flags.port) : 4321;
    const handle = await previewSite({ distDir, port });
    console.log(`Vista previa en ${handle.url} (Ctrl+C para cerrar)`);
    process.on("SIGINT", async () => {
      await handle.close();
      process.exit(0);
    });
    return;
  }

  console.log("Comandos\n  generate <negocio> [--workspaces <dir>] [--out <dir-dentro-de-website>] [--siteUrl <url>] [--serve] [--port 4321]\n  preview <directorio-dist> [--port 4321]");
}

void main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
