import type {
  AnalyticsCollectionStatus as CollectionStatus,
  AnalyticsIngestItem as AnalyticsItem,
  AnalyticsPlatform as Platform,
} from "@mos/schemas";
import { readFacebook } from "./facebook.ts";
import { readInstagram } from "./instagram.ts";
import { embeddedJson, hasMetrics, label, records, visible } from "./reading.ts";
import { readTikTok } from "./tiktok.ts";
import type { PageReading, PageRequest, ProfileIdentity, SiteReader } from "./types.ts";
import { isExpectedPage, isPrivatePage, redirectStatus } from "./urls.ts";
import { readYouTube } from "./youtube.ts";

const readers: Record<Platform, SiteReader> = {
  facebook: readFacebook,
  instagram: readInstagram,
  tiktok: readTikTok,
  youtube: readYouTube,
};

function hasVisible(document: Document, selector: string): boolean {
  return [...document.querySelectorAll(selector)].some(visible);
}

function pageBlock(document: Document, platform: Platform, roots: unknown[]): Exclude<CollectionStatus, "ok" | "error"> | undefined {
  const redirect = redirectStatus(platform, document.URL);
  if (redirect) return redirect;
  const headings = label([document.title, ...[...document.querySelectorAll("h1, [role='alert'], [role='alertdialog']")].filter(visible)
    .map((heading) => heading.textContent ?? "")].join(" "));
  const modals = [...document.querySelectorAll("[role='dialog'], dialog[open]")].filter(visible);
  if (hasVisible(document, 'iframe[src*="/recaptcha/api2/bframe"], iframe[src*="hcaptcha.com/captcha"][title], iframe[src*="challenges.cloudflare.com"][title], #captcha-verify-container, [data-e2e="captcha-verify-container"], #captcha_container')
    || /verify (that )?you are (a )?human|security (check|verification)|confirm (it.?s you|your identity)|verifica que eres humano|verificacion de seguridad|confirma tu identidad|verifica di essere umano/.test(headings)
    || modals.some((dialog) => /captcha|security verification|verificacion de seguridad|verifica di essere umano/.test(label(dialog.textContent ?? "")))) return "captcha";
  if (hasVisible(document, "form input[type='password']")
    || /^(?:(?:log|sign) in|iniciar sesion|accedi)(?:\s*[|·-]|\s*$)/.test(headings)
    || /(?:log|sign) in to (?:continue|view|see)|inicia sesion para (?:continuar|ver)|accedi per (?:continuare|vedere)/.test(headings)
    || modals.some((dialog) => /log in to (?:continue|view|see)|inicia sesion para (?:continuar|ver)|accedi per (?:continuare|vedere)/.test(label(dialog.textContent ?? "")))) return "login_wall";
  if (/page (?:not found|isn.t available|isn’t available)|couldn.t find this account|video (?:unavailable|not found)|pagina (?:no (?:disponible|encontrada)|non (?:disponibile|trovata))|cuenta no encontrada|esta pagina no esta disponible|sorry, this page isn.t available/.test(headings)) return "not_found";
  for (const node of records(roots)) {
    if (node.playabilityStatus && platform === "youtube") {
      const { status, reason } = node.playabilityStatus as { status?: unknown; reason?: unknown };
      if (status === "LOGIN_REQUIRED") {
        return /bot|human|robot/i.test(typeof reason === "string" ? reason : "") ? "captcha" : "login_wall";
      }
      if (status === "ERROR" || status === "UNPLAYABLE") return "not_found";
    }
    if (node["webapp.user-detail"] && platform === "tiktok") {
      const { statusCode } = node["webapp.user-detail"] as { statusCode?: unknown };
      if (statusCode === 10222) return "login_wall";
      if (statusCode === 10221) return "not_found";
    }
  }
}

const messages: Record<Exclude<CollectionStatus, "ok">, string> = {
  login_wall: "La red pide iniciar sesión o confirmar el acceso.",
  captcha: "La red pide una verificación. Se detuvo la lectura de esta red.",
  not_found: "La página no está disponible.",
  error: "No se encontraron métricas en la página.",
};

export function readDocument(document: Document, profile: ProfileIdentity, page: PageRequest): PageReading {
  const item: AnalyticsItem = { ...profile, status: "ok", posts: [] };
  const next: PageRequest[] = [];
  const roots = embeddedJson(document, profile.platform);
  const block = pageBlock(document, profile.platform, roots);
  if (block) return { item: { ...item, status: block, message: messages[block] }, next };
  if (!isExpectedPage(profile.platform, page, document.URL) || (isPrivatePage(page.kind) && !profile.isOwn)) {
    return { item: { ...item, status: "error", message: "La página redirigió fuera de la vista prevista." }, next };
  }
  readers[profile.platform]({ document, page, profile, roots, item, next });
  if (isPrivatePage(page.kind)) {
    const hasPostMetrics = item.posts.some(({ externalId: _id, url: _url, type: _type, ...metrics }) => hasMetrics(metrics));
    if (item.accountInsights || hasPostMetrics || (page.kind === "content" && next.length > 0)) return { item, next };
    return { item: { ...item, status: "error", message: "El panel no mostró métricas o no se pudo confirmar la cuenta activa." }, next };
  }
  if (page.kind === "post" ? item.posts.some((post) => post.publishedAt || hasMetrics(post)) : item.profile || item.posts.length) {
    return { item, next };
  }
  return { item: { ...item, status: "error", message: messages.error }, next };
}

export function extract(profile: ProfileIdentity, page: PageRequest): PageReading {
  return readDocument(document, profile, page);
}
