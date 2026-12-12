
export type ChatIntent = "business" | "contents" | "rules" | "calendar" | "ideas" | "web" | "inventory" | "revisions" | "general";

export function classifyChatIntent(text: string): ChatIntent {
  if (/tono|marca|objetiv|público|audiencia|negocio/i.test(text)) return "business";
  if (/regla|correcci|subtítul|gancho/i.test(text)) return "rules";
  if (/calendario|publicaci|programad|esta semana|viernes|lunes/i.test(text)) return "calendar";
  if (/analític|métric|web|umami|visitas|visitantes|tráfico|sesiones|sitio|página/i.test(text)) return "web";
  if (/revisi[oó]n|versi[oó]n|versiones|calidad|\bqa\b|\ben uso\b|aprob/i.test(text)) return "revisions";
  if (/inventario|archivo|vídeo|clip|material|foto/i.test(text)) return "inventory";
  if (/ideas|promocion|pizza|campaña/i.test(text)) return "ideas";
  if (/pieza|contenido|publicaciones/i.test(text)) return "contents";
  return "general";
}

type Context = Record<string, unknown>;

export function selectChatContext<T extends Context>(context: T, intent: ChatIntent): Partial<T> {
  const keys: Record<ChatIntent, string[]> = {
    business: ["business"], contents: ["business", "contents"], rules: ["business", "rules"],
    calendar: ["business", "calendar", "contents"], ideas: ["business", "rules", "inventory", "contents"],
    web: ["business", "webAnalytics"], inventory: ["business", "inventory"],
    revisions: ["business", "recentRevisions", "contents"], general: Object.keys(context),
  };
  return Object.fromEntries(keys[intent].filter((key) => key in context).map((key) => [key, context[key]])) as Partial<T>;
}

export function selectChatTools<T extends Record<string, unknown>>(tools: T, intent: ChatIntent, includeMutations = true): Partial<T> {
  const names: Record<ChatIntent, string[]> = {
    business: ["get_business"], contents: ["list_contents", "get_content", "search"], rules: ["list_rules"],
    calendar: ["get_calendar", "list_contents"], ideas: ["search", "list_assets"], web: [],
    inventory: ["list_assets"], revisions: ["get_content", "use_revision"],
    general: Object.keys(tools),
  };
  const selected = names[intent].filter((name) => name in tools);
  if (includeMutations && "propose_change" in tools) selected.push("propose_change");
  return Object.fromEntries(selected.map((name) => [name, tools[name]])) as Partial<T>;
}
