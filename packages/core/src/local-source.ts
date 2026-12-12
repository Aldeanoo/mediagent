import { lstat, realpath } from "node:fs/promises";
import { homedir } from "node:os";
import { delimiter, isAbsolute, parse, relative, resolve, sep } from "node:path";
import { LocalFolderPath, StyleReferenceId } from "@mos/schemas";
import { WorkspaceError } from "@mos/workspace";

const windows = process.platform === "win32";
const inside = (parent: string, child: string) => {
  const path = relative(parent, child);
  return path !== ".." && !path.startsWith(".." + sep) && !isAbsolute(path);
};

const protectedPosix = ["/bin", "/boot", "/dev", "/etc", "/lib", "/lib64", "/proc", "/root", "/run", "/sbin", "/sys", "/usr", "/var", "/System", "/Library", "/private"];
const windowsSystem = /^(?:windows|winnt|program files(?: \(x86\))?|programdata|recovery|system volume information|\$recycle\.bin|documents and settings)$/i;
const windowsSpecial = /^(?:con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(?:\.|$)/i;
const privatePart = /^(?:\.ssh|\.aws|\.gnupg|\.azure|\.kube|\.config|\.local|\.git|\.env(?:\..*)?|keychains|credentials)$/i;

function protectedPath(path: string) {
  const parts = path.slice(parse(path).root.length).split(sep).filter(Boolean);
  return parts.some((part) => privatePart.test(part))
    || (windows ? windowsSystem.test(parts[0] ?? "") : protectedPosix.some((dir) => inside(dir, path)));
}

function allowed(path: string) {
  const configured = process.env.MOS_IMPORT_ROOTS?.split(delimiter).map((root) => root.trim()).filter(Boolean);
  if (configured?.length) {
    return configured.some((root) => isAbsolute(root) && inside(resolve(root), path));
  }
  if (inside(homedir(), path)) {
    return !relative(homedir(), path).split(sep).some((part) => /^(?:appdata|library)$/i.test(part));
  }
  if (windows) {
    return /^[a-z]:\\$/i.test(parse(path).root)
      && parse(path).root.toLowerCase() !== parse(process.env.SystemRoot ?? homedir()).root.toLowerCase();
  }
  return ["/mnt", "/media", "/Volumes"].some((root) => inside(root, path));
}

export function isPrivateReferencePath(path: string) {
  const segments = path.split(sep);
  return segments.some((segment, index) => segment.toLowerCase() === "references" &&
    StyleReferenceId.safeParse(segments[index + 1]).success);
}

function rejected() {
  return new WorkspaceError("invalid", "La ruta está fuera de las carpetas permitidas o apunta a una carpeta protegida.");
}

/** Validate on the machine that owns the original, before walking or probing it. */
export async function validateLocalSource(path: string, kind: "directory" | "file" = "directory"): Promise<string> {
  const parsed = LocalFolderPath.safeParse(path);
  if (!parsed.success || !(windows ? /^[a-z]:[\\/]/i : /^\//).test(parsed.data)) {
    throw new WorkspaceError("invalid", "Introduce una ruta absoluta a una carpeta del equipo.");
  }
  if (windows && parsed.data.slice(2).split(/[\\/]/).some((part) =>
    /[:*?"<>|]|[. ]$/.test(part) || windowsSpecial.test(part))) throw rejected();
  const absolute = resolve(parsed.data);
  if (absolute === parse(absolute).root || protectedPath(absolute) || !allowed(absolute)) throw rejected();

  const canonical = await realpath(absolute).catch(() => undefined);
  if (!canonical) throw new WorkspaceError("not_found", "La ruta no existe o el trabajador no tiene acceso.");
  if (relative(absolute, canonical) !== "" || protectedPath(canonical) || !allowed(canonical)) throw rejected();
  if (isPrivateReferencePath(canonical)) {
    throw new WorkspaceError("invalid", "El vídeo de referencia y sus derivados son privados y no se pueden importar.");
  }
  const info = await lstat(canonical);
  if (info.isSymbolicLink() || (kind === "directory" ? !info.isDirectory() : !info.isFile() || info.nlink > 1)) {
    throw new WorkspaceError("invalid", "Selecciona una carpeta o archivo multimedia regular del equipo.");
  }
  return canonical;
}
