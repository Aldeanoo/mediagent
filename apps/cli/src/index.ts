import { createHash } from "node:crypto";
import { hostname } from "node:os";
import { join, resolve } from "node:path";
import { BusinessId, LinkCompleteBody, SyncChange } from "@mos/schemas";
import { createApiClient, SyncClient } from "@mos/sync";
import { Command } from "commander";
import { z } from "zod";
import { apiOrigin, configDir, loadCredentials, loadEnv, loadSettings, root, saveCredentials, saveSettings } from "./config.ts";
import { doctor } from "./doctor.ts";
import { detectDeviceCapabilities, detectDeviceMetadata, loadAdapter } from "./modules.ts";
import { workerLoop } from "./worker.ts";

loadEnv();
const program = new Command()
  .name("marketing-os").description("Conecta el espacio de trabajo local con Marketing OS.")
  .option("--api-url <url>", "URL de la API");

const origin = (fallback?: string) =>
  apiOrigin(program.opts<{ apiUrl?: string }>().apiUrl || process.env.MOS_API_URL || fallback || "http://127.0.0.1:8787");

async function session() {
  const credentials = await loadCredentials();
  if (!credentials) throw new Error("Enlaza este equipo con marketing-os link --code CODIGO.");
  const apiUrl = origin(credentials.apiUrl);
  if (apiUrl !== credentials.apiUrl) throw new Error("El token pertenece a otra API. Vuelve a enlazar el dispositivo.");
  return { credentials, apiUrl, call: createApiClient({ baseUrl: apiUrl, token: credentials.deviceToken }) };
}

program.command("init").description("Selecciona el negocio y la carpeta de trabajo para este equipo.")
  .option("--business-id <id>", "Identificador del negocio")
  .option("--workspace-dir <dir>", "Raíz de espacios de trabajo")
  .option("--adapter <file>", "Módulo del adaptador de sincronización")
  .action(async (options: { businessId?: string; workspaceDir?: string; adapter?: string }) => {
    const credentials = await loadCredentials();
    const previous = await loadSettings();
    const apiUrl = origin(credentials?.apiUrl ?? previous?.apiUrl);
    const allowed = credentials?.apiUrl === apiUrl ? credentials.businessIds : undefined;
    const fallback = previous?.apiUrl === apiUrl ? previous.businessId : undefined;
    const businessId = BusinessId.parse(options.businessId ?? (allowed?.length === 1 ? allowed[0] : fallback));
    if (allowed && !allowed.includes(businessId)) throw new Error("Este equipo no está enlazado a ese negocio.");
    await saveSettings({
      apiUrl, businessId,
      workspaceDir: options.workspaceDir ? resolve(options.workspaceDir) : previous?.workspaceDir,
      adapter: options.adapter ? resolve(options.adapter) : previous?.adapter,
    });
    console.log("Configuración guardada para", businessId);
  });

program.command("doctor").description("Comprueba los requisitos del equipo.")
  .option("--dir <dir>", "Carpeta donde comprobar escritura")
  .action(async (options: { dir?: string }) => doctor(resolve(options.dir ?? (await loadSettings())?.workspaceDir ?? process.cwd())));

program.command("link").alias("login").description("Enlaza el equipo con el código que muestra la web.")
  .requiredOption("--code <code>", "Código de ocho caracteres")
  .option("--name <name>", "Nombre para este dispositivo", hostname().slice(0, 80))
  .action(async (options: { code: string; name: string }) => {
    const settings = await loadSettings();
    const apiUrl = origin(settings?.apiUrl ?? (await loadCredentials())?.apiUrl);
    const capabilities = await detectDeviceCapabilities();
    const metadata = await detectDeviceMetadata({ workspaceDir: settings?.workspaceDir, businessId: settings?.businessId });
    const linked = await createApiClient({ baseUrl: apiUrl })("linkComplete", {
      body: LinkCompleteBody.parse({ code: options.code.trim().toUpperCase(), deviceName: options.name, capabilities, metadata }),
    });
    await saveCredentials({ ...linked, apiUrl });
    console.log("Dispositivo enlazado", linked.deviceId);
  });

program.command("sync").description("Envía cambios pendientes y descarga cambios del negocio.")
  .option("--adapter <file>", "Módulo del adaptador de sincronización")
  .option("--resolve <choice>", "Conserva el registro local o remoto de un conflicto (local|remote)")
  .option("--entity <type>", "Tipo del registro en conflicto")
  .option("--id <id>", "Identificador del registro en conflicto")
  .option("--remote-version <number>", "Versión remota que se revisó")
  .action(async (options: { adapter?: string; resolve?: string; entity?: string; id?: string; remoteVersion?: string }) => {
    const { credentials, apiUrl, call } = await session();
    const stored = await loadSettings();
    const settings = stored?.apiUrl === apiUrl ? stored : undefined;
    const businessId = settings?.businessId ?? credentials.businessIds[0];
    if (!businessId || !credentials.businessIds.includes(businessId)) throw new Error("Selecciona un negocio enlazado con marketing-os init.");
    const modulePath = options.adapter ?? process.env.MOS_WORKSPACE_ADAPTER ?? settings?.adapter;
    const workspaceDir = settings?.workspaceDir ?? resolve(root, process.env.MOS_WORKSPACES_DIR || "workspaces");
    const scope = modulePath ? apiUrl : JSON.stringify([apiUrl, workspaceDir]);
    const suffix = createHash("sha256").update(scope).digest("hex").slice(0, 12);
    const queueFile = join(configDir, "sync", businessId + "-" + suffix + ".json");
    const adapter = await loadAdapter(modulePath, { workspaceDir, stateFile: queueFile + ".bases" });
    const sync = new SyncClient({
      baseUrl: apiUrl, token: credentials.deviceToken, businessId, adapter,
      queueFile, workspaceAuthoritative: !modulePath,
    });
    if (options.resolve || options.entity || options.id || options.remoteVersion) {
      const target = z.object({
        choice: z.enum(["local", "remote"]), entity: SyncChange.shape.entity,
        id: z.string().min(1), version: z.coerce.number().int().positive(),
      }).safeParse({ choice: options.resolve, entity: options.entity, id: options.id, version: options.remoteVersion });
      if (!target.success) throw new Error("Para resolver un conflicto indica --resolve local|remote, --entity, --id y --remote-version.");
      await sync.resolve(target.data);
    }
    const result = await sync.sync();
    const conflicts = [...result.push.conflicts, ...result.pull.conflicts];
    let sent = result.push.applied.length;
    let received = result.pull.changes.length;
    if (!conflicts.length && await adapter.publishLocalRenders?.(businessId, call)) {
      const files = await sync.sync();
      sent += files.push.applied.length;
      received += files.pull.changes.length;
      conflicts.push(...files.push.conflicts, ...files.pull.conflicts);
    }
    console.log(`Enviados ${sent}. Recibidos ${received}. Conflictos ${conflicts.length}.`);
    if (conflicts.length) {
      const unique = new Map(conflicts.map((item) => [item.entity + ":" + item.id, item]));
      console.table([...unique.values()].map((item) => ({
        entidad: item.entity, id: item.id, versionRemota: z.object({ version: z.number() }).safeParse(item.current).data?.version,
        // A refused change stays pending: the reason says what to fix before the next sync.
        motivo: item.reason?.message,
      })));
      process.exitCode = 2;
    }
  });

program.command("status").description("Muestra los trabajos del equipo.")
  .option("--business-id <id>", "Filtra por negocio")
  .action(async (options: { businessId?: string }) => {
    const { call } = await session();
    const jobs = await call("listJobs", { query: { businessId: BusinessId.optional().parse(options.businessId) } });
    console.table(jobs.map((job) => ({ id: job.id, tipo: job.type, estado: job.status, progreso: Math.round(job.progress * 100) + "%", error: job.error?.message })));
  });

program.command("worker").description("Reclama y ejecuta trabajos locales.")
  .option("--once", "Realiza una sola consulta a la cola")
  .option("--types <types...>", "Tipos de trabajo aceptados")
  .option("--workspace-dir <dir>", "Raíz de espacios de trabajo")
  .action(async (options: { once?: boolean; types?: string[]; workspaceDir?: string }) => {
    const { call, credentials, apiUrl } = await session();
    const stored = await loadSettings();
    const workspaceDir = options.workspaceDir ?? (stored?.apiUrl === apiUrl ? stored.workspaceDir : undefined);
    const businessId = stored?.apiUrl === apiUrl ? stored.businessId : credentials.businessIds[0];
    await workerLoop(call, { ...options, workspaceDir, businessId, deviceId: credentials.deviceId });
  });

try {
  await program.parseAsync(process.argv);
} catch (error) {
  console.error(error instanceof Error ? error.message : "No se pudo ejecutar el comando.");
  process.exitCode = 1;
}
