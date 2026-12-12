"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  ArrowRightLeft,
  BarChart3,
  BookMarked,
  CalendarDays,
  Clapperboard,
  Clock,
  FileVideo2,
  FolderKanban,
  Globe,
  History,
  Laptop,
  LayoutDashboard,
  MessageSquareText,
  Palette,
  Plus,
  RotateCcw,
  Search,
  Settings,
  Sparkles,
} from "lucide-react";
import { toast } from "sonner";
import type {
  Calendar,
  Campaign,
  ContentItem,
  MediaAsset,
  Revision,
  SearchResultItem,
  StyleReference,
} from "@mos/schemas";
import { useWorkspace } from "@/components/providers/workspace-provider";
import {
  CommandDialog,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
  CommandShortcut,
} from "@/components/ui/command";
import { Spinner } from "@/components/ui/spinner";
import { api } from "@/lib/api";
import { resetMockState } from "@/lib/mock-store";
import { REVISION_STATUS_LABELS, revisionSearchStatus } from "@/lib/versions";
import {
  highlightSegments,
  readRecentSearches,
  saveRecentSearch,
  scoreTextMatch,
  type RecentSearchEntry,
} from "@/lib/search-index";
import {
  CALENDAR_STATUS_LABELS,
  CAMPAIGN_STATUS_LABELS,
  cn,
  CONTENT_STATUS_LABELS,
  formatDateShort,
  RULE_SCOPE_LABELS,
  STYLE_REFERENCE_STATUS_LABELS,
} from "@/lib/utils";
import { referenceDisplayTitle, summarizeStyleProfile } from "@/lib/style-reference-helpers";

type PaletteGroup =
  | "recent"
  | "actions"
  | "pages"
  | "content"
  | "revision"
  | "style"
  | "rule"
  | "asset"
  | "campaign"
  | "calendar"
  | "analytics";

interface PaletteItem {
  id: string;
  group: PaletteGroup;
  title: string;
  subtitle?: string;
  snippet?: string;
  shortcut?: string;
  badge?: string;
  href?: string;
  keywords: string[];
  icon: React.ComponentType<{ className?: string }>;
  onSelect: () => void;
  score?: number;
}

const GROUP_LABELS: Record<PaletteGroup, string> = {
  recent: "Recientes",
  actions: "Acciones rápidas",
  pages: "Páginas",
  content: "Piezas de contenido",
  revision: "Revisiones",
  style: "Estilos y referencias",
  rule: "Reglas del negocio",
  asset: "Medios del inventario",
  campaign: "Campañas",
  calendar: "Calendario",
  analytics: "Analíticas e integraciones",
};

const GROUP_ORDER: PaletteGroup[] = [
  "content",
  "revision",
  "style",
  "rule",
  "asset",
  "campaign",
  "calendar",
  "analytics",
  "pages",
  "actions",
];

function iconForKind(kind: string): React.ComponentType<{ className?: string }> {
  switch (kind) {
    case "content":
      return Clapperboard;
    case "revision":
      return History;
    case "style":
      return Palette;
    case "rule":
      return BookMarked;
    case "asset":
      return FileVideo2;
    case "campaign":
      return FolderKanban;
    case "calendar":
      return CalendarDays;
    case "analytics":
      return BarChart3;
    default:
      return Search;
  }
}

function statusBadgeForResult(kind: string, status?: string): string | undefined {
  if (!status) return undefined;
  if (kind === "content") {
    return (CONTENT_STATUS_LABELS as Record<string, string>)[status] ?? status;
  }
  if (kind === "revision") {
    return (REVISION_STATUS_LABELS as Record<string, string>)[status] ?? status;
  }
  if (kind === "campaign") {
    return CAMPAIGN_STATUS_LABELS[status] ?? status;
  }
  if (kind === "calendar") {
    return CALENDAR_STATUS_LABELS[status] ?? status;
  }
  if (kind === "rule") {
    return status === "active" ? "Activa" : "Pausada";
  }
  if (kind === "style") {
    return STYLE_REFERENCE_STATUS_LABELS[status] ?? status;
  }
  if (kind === "asset") {
    if (status === "usable") return "Usable";
    if (status === "unusable") return "Descarte";
    return status === "local" ? "Solo local" : status;
  }
  return status;
}

function HighlightedText({
  text,
  query,
  className,
}: {
  text: string;
  query: string;
  className?: string;
}) {
  const segments = React.useMemo(() => highlightSegments(text, query), [text, query]);
  return (
    <span className={className}>
      {segments.map((seg, i) =>
        seg.match ? (
          <mark
            key={i}
            className="rounded-xs bg-primary-soft px-0.5 text-primary font-semibold"
          >
            {seg.text}
          </mark>
        ) : (
          <React.Fragment key={i}>{seg.text}</React.Fragment>
        )
      )}
    </span>
  );
}

interface LoadedWorkspaceData {
  businessId: string;
  campaigns: Campaign[];
  contents: ContentItem[];
  revisions: Revision[];
  assets: MediaAsset[];
  calendar: Calendar | null;
  styleReferences: StyleReference[];
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  return target.isContentEditable || target.closest("[contenteditable='true']") !== null;
}

export function GlobalSearch() {
  const router = useRouter();
  const {
    businesses,
    activeBusinessId,
    activeBundle,
    isMock,
    selectBusiness,
    refreshAll,
  } = useWorkspace();

  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const [isMac, setIsMac] = React.useState(false);
  const [recents, setRecents] = React.useState<RecentSearchEntry[]>([]);
  const [loadedData, setLoadedData] = React.useState<LoadedWorkspaceData | null>(null);
  const [remoteResults, setRemoteResults] = React.useState<SearchResultItem[]>([]);
  const [searchingRemote, setSearchingRemote] = React.useState(false);

  React.useEffect(() => {
    setIsMac(/Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent));
  }, []);

  React.useEffect(() => {
    setRecents(readRecentSearches(activeBusinessId));
  }, [activeBusinessId, open]);

  // Global keyboard shortcuts: Ctrl+K / Cmd+K and "/"
  React.useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setOpen((prev) => !prev);
        return;
      }
      if (
        event.key === "/" &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey &&
        !open &&
        !isEditableElement(event.target)
      ) {
        event.preventDefault();
        setOpen(true);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open]);

  // Preload client search index when dialog opens for active business
  React.useEffect(() => {
    if (!open || !activeBusinessId) return;
    if (loadedData?.businessId === activeBusinessId) return;
    let cancelled = false;

    void (async () => {
      try {
        const [campaigns, assets, calendar, styleReferences] = await Promise.all([
          api.listCampaigns(activeBusinessId).catch(() => [] as Campaign[]),
          api.listAssets(activeBusinessId).catch(() => [] as MediaAsset[]),
          api.getCalendar(activeBusinessId).catch(() => null),
          api.listStyleReferences?.(activeBusinessId)?.catch(() => [] as StyleReference[]) ??
            Promise.resolve([] as StyleReference[]),
        ]);
        const campaignDetails = await Promise.all(
          campaigns.map((c) => api.getCampaign(c.id).catch(() => null))
        );
        const contents = campaignDetails.flatMap((d) => d?.contents ?? []);
        const contentDetails = await Promise.all(
          contents.slice(0, 25).map((item) => api.getContent(item.id).catch(() => null))
        );
        const revisions = contentDetails.flatMap((d) => d?.revisions ?? []);
        if (!cancelled) {
          setLoadedData({
            businessId: activeBusinessId,
            campaigns,
            contents,
            revisions,
            assets,
            calendar,
            styleReferences,
          });
        }
      } catch {
        // Fallback smoothly to remote search endpoint and static entries.
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [open, activeBusinessId, loadedData?.businessId]);

  // Debounced API search for transcripts & inventory not in client memory
  React.useEffect(() => {
    const trimmed = query.trim();
    if (!open || !activeBusinessId || trimmed.length < 2) {
      setRemoteResults([]);
      setSearchingRemote(false);
      return;
    }

    let cancelled = false;
    setSearchingRemote(true);
    const timer = window.setTimeout(() => {
      void api
        .searchBusiness(activeBusinessId, trimmed, 30)
        .then((res) => {
          if (!cancelled) setRemoteResults(res.results);
        })
        .catch(() => {
          if (!cancelled) setRemoteResults([]);
        })
        .finally(() => {
          if (!cancelled) setSearchingRemote(false);
        });
    }, 150);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, activeBusinessId, query]);

  const navigateAndRemember = React.useCallback(
    (entry: RecentSearchEntry) => {
      const updated = saveRecentSearch(activeBusinessId, entry);
      setRecents(updated);
      setOpen(false);
      setQuery("");
      router.push(entry.href);
    },
    [activeBusinessId, router]
  );

  const activeRules = activeBundle?.preferences.rules;
  const activeStyles = activeBundle?.preferences.styles;

  // Build full client index
  const clientItems = React.useMemo<PaletteItem[]>(() => {
    const items: PaletteItem[] = [];

    // Pages
    const pages: Array<{
      id: string;
      title: string;
      subtitle: string;
      href: string;
      shortcut?: string;
      icon: React.ComponentType<{ className?: string }>;
      keywords: string[];
    }> = [
      {
        id: "page-panel",
        title: "Panel",
        subtitle: "Resumen del negocio, campañas y actividad",
        href: "/app",
        shortcut: "G P",
        icon: LayoutDashboard,
        keywords: ["inicio", "dashboard", "resumen", "panel"],
      },
      {
        id: "page-studio",
        title: "Estudio de contenido",
        subtitle: "Piezas, revisiones 720p/4K e inventario",
        href: "/app/studio",
        shortcut: "G S",
        icon: Clapperboard,
        keywords: ["estudio", "reels", "videos", "inventario", "piezas"],
      },
      {
        id: "page-studio-styles",
        title: "Estudio · Estilos",
        subtitle: "Estilos del negocio y referencias de vídeo",
        href: "/app/studio?tab=styles",
        icon: Palette,
        keywords: ["estilos", "referencias", "ritmo", "bpm", "color", "asmr"],
      },
      {
        id: "page-rules",
        title: "Reglas del negocio",
        subtitle: "Memoria editorial y referencias visuales",
        href: "/app/rules",
        shortcut: "G R",
        icon: BookMarked,
        keywords: ["reglas", "preferencias", "marca", "aprendidas", "adjuntos"],
      },
      {
        id: "page-chat",
        title: "Chat",
        subtitle: "Conversa con el agente del estudio",
        href: "/app/chat",
        shortcut: "G C",
        icon: MessageSquareText,
        keywords: ["agente", "asistente", "chat", "preguntar"],
      },
      {
        id: "page-calendar",
        title: "Calendario",
        subtitle: "Planificación y entregas programadas",
        href: "/app/calendar",
        shortcut: "G L",
        icon: CalendarDays,
        keywords: ["calendario", "fechas", "publicacion", "programado"],
      },
      {
        id: "page-website",
        title: "Estudio web",
        subtitle: "Generación y descarga del sitio Astro",
        href: "/app/website",
        shortcut: "G W",
        icon: Globe,
        keywords: ["web", "sitio", "astro", "landing"],
      },
      {
        id: "page-analytics",
        title: "Analíticas",
        subtitle: "Redes sociales, tráfico web Umami y actividad editorial",
        href: "/app/analytics",
        shortcut: "G A",
        icon: BarChart3,
        keywords: ["analiticas", "redes sociales", "metricas", "umami", "trafico", "informe"],
      },
      {
        id: "page-analytics-social",
        title: "Analíticas · Redes sociales",
        subtitle: "Importar estadísticas, extensión y competencia",
        href: "/app/analytics?tab=redes",
        icon: BarChart3,
        keywords: ["redes sociales", "instagram", "tiktok", "youtube", "facebook", "estadisticas"],
      },
      {
        id: "page-analytics-web",
        title: "Analíticas · Web (Umami)",
        subtitle: "Visitantes, páginas, referentes, dispositivos y filtros Umami",
        href: "/app/analytics?tab=web",
        icon: Globe,
        keywords: ["web", "umami", "visitantes", "trafico", "utm", "eventos"],
      },
      {
        id: "page-settings",
        title: "Configuración",
        subtitle: "Perfil, repositorio local, dispositivos y cómputo",
        href: "/app/settings",
        shortcut: "G ,",
        icon: Settings,
        keywords: ["ajustes", "configuracion", "perfil", "dispositivos", "repositorio"],
      },
    ];

    for (const p of pages) {
      items.push({
        id: p.id,
        group: "pages",
        title: p.title,
        subtitle: p.subtitle,
        shortcut: p.shortcut,
        href: p.href,
        keywords: p.keywords,
        icon: p.icon,
        onSelect: () =>
          navigateAndRemember({
            id: p.id,
            kind: "pages",
            title: p.title,
            subtitle: p.subtitle,
            href: p.href,
          }),
      });
    }

    // Quick Actions
    items.push(
      {
        id: "action-new-piece",
        group: "actions",
        title: "Nueva pieza",
        subtitle: "Proponer un nuevo reel o publicación en el estudio",
        shortcut: "N",
        href: "/app/chat",
        keywords: ["crear", "nueva pieza", "nuevo reel", "generar video", "contenido"],
        icon: Sparkles,
        onSelect: () =>
          navigateAndRemember({
            id: "action-new-piece",
            kind: "actions",
            title: "Nueva pieza",
            subtitle: "Abrir Chat para crear una pieza",
            href: "/app/chat",
          }),
      },
      {
        id: "action-add-style-ref",
        group: "actions",
        title: "Nueva referencia de estilo",
        subtitle: "Analizar un vídeo o enlace de referencia en Estudio › Estilos",
        href: "/app/studio?tab=styles&new=1",
        keywords: ["nueva referencia", "estilo", "analizar video", "tiktok", "instagram", "youtube"],
        icon: Palette,
        onSelect: () =>
          navigateAndRemember({
            id: "action-add-style-ref",
            kind: "actions",
            title: "Nueva referencia de estilo",
            subtitle: "Estudio · Estilos",
            href: "/app/studio?tab=styles&new=1",
          }),
      },
      {
        id: "action-add-rule",
        group: "actions",
        title: "Añadir regla",
        subtitle: "Crear una nueva regla editorial en Reglas del negocio",
        shortcut: "R",
        href: "/app/rules?new=1",
        keywords: ["nueva regla", "anadir regla", "criterio", "preferencia"],
        icon: Plus,
        onSelect: () =>
          navigateAndRemember({
            id: "action-add-rule",
            kind: "actions",
            title: "Añadir regla",
            subtitle: "Ir al formulario de reglas",
            href: "/app/rules?new=1",
          }),
      },
      {
        id: "action-analytics",
        group: "actions",
        title: "Ir a Analíticas",
        subtitle: "Revisar tráfico y rendimiento editorial",
        href: "/app/analytics",
        keywords: ["analiticas", "estadisticas", "trafico", "umami"],
        icon: BarChart3,
        onSelect: () =>
          navigateAndRemember({
            id: "action-analytics",
            kind: "actions",
            title: "Ir a Analíticas",
            subtitle: "Analíticas del negocio",
            href: "/app/analytics",
          }),
      },
      {
        id: "action-devices",
        group: "actions",
        title: "Gestionar dispositivos",
        subtitle: "Ver o revocar equipos locales vinculados",
        href: "/app/settings?tab=devices",
        keywords: ["dispositivos", "vincular", "worker", "equipo local"],
        icon: Laptop,
        onSelect: () =>
          navigateAndRemember({
            id: "action-devices",
            kind: "actions",
            title: "Gestionar dispositivos",
            subtitle: "Configuración · Dispositivos",
            href: "/app/settings?tab=devices",
          }),
      },
      {
        id: "action-new-business",
        group: "actions",
        title: "Crear nuevo negocio",
        subtitle: "Iniciar el onboarding de otro espacio de trabajo",
        href: "/onboarding",
        keywords: ["nuevo negocio", "onboarding", "espacio", "crear"],
        icon: Plus,
        onSelect: () =>
          navigateAndRemember({
            id: "action-new-business",
            kind: "actions",
            title: "Crear nuevo negocio",
            subtitle: "Configuración inicial",
            href: "/onboarding",
          }),
      }
    );

    // Switch business quick actions
    for (const biz of businesses) {
      if (biz.id === activeBusinessId) continue;
      items.push({
        id: `action-switch-${biz.id}`,
        group: "actions",
        title: `Cambiar negocio a ${biz.name}`,
        subtitle: biz.isExample ? "Negocio de ejemplo" : biz.sector ?? "Espacio de trabajo",
        keywords: ["cambiar negocio", "workspace", biz.name, biz.slug],
        icon: ArrowRightLeft,
        onSelect: () => {
          selectBusiness(biz.id);
          setOpen(false);
          setQuery("");
          toast.message(`Negocio activo: ${biz.name}`);
        },
      });
    }

    if (isMock) {
      items.push({
        id: "action-reset-demo",
        group: "actions",
        title: "Restaurar demostración",
        subtitle: "Reiniciar los datos locales de Pizzeria Fuoco Lento",
        keywords: ["restaurar", "demo", "reiniciar", "reset", "fuoco lento"],
        icon: RotateCcw,
        onSelect: () => {
          resetMockState();
          void refreshAll();
          setLoadedData(null);
          setOpen(false);
          setQuery("");
          toast.success("Datos de demostración restaurados");
        },
      });
    }

    // Saved business styles (always in memory from WorkspaceContext)
    for (const style of activeStyles ?? []) {
      const href = "/app/studio?tab=styles";
      const summary = summarizeStyleProfile(style.profile);
      items.push({
        id: style.id,
        group: "style",
        title: style.name,
        subtitle: summary,
        badge: "Estilo del negocio",
        href,
        keywords: [
          "estilo",
          style.name,
          summary,
          style.profile.hook.technique,
          style.profile.music.mood ?? "",
          style.profile.color.preset,
          style.profile.subtitles.style,
        ],
        icon: Palette,
        onSelect: () =>
          navigateAndRemember({
            id: style.id,
            kind: "style",
            title: style.name,
            subtitle: summary,
            href,
          }),
      });
    }

    // Active business rules (always in memory from WorkspaceContext)
    for (const rule of activeRules ?? []) {
      const feedback = rule.source.kind === "correction" ? rule.source.feedback : undefined;
      const attCaptions = (rule.attachments ?? []).map((a) => a.caption ?? "").filter(Boolean);
      const href = `/app/rules?rule=${rule.id}`;
      items.push({
        id: rule.id,
        group: "rule",
        title: rule.text,
        subtitle: `${RULE_SCOPE_LABELS[rule.scope] ?? rule.scope}${feedback ? ` · Corrección: ${feedback}` : ""}`,
        badge: rule.active ? "Activa" : "Pausada",
        href,
        keywords: [
          rule.scope,
          RULE_SCOPE_LABELS[rule.scope] ?? "",
          feedback ?? "",
          ...attCaptions,
          rule.active ? "activa" : "pausada",
        ],
        icon: BookMarked,
        onSelect: () =>
          navigateAndRemember({
            id: rule.id,
            kind: "rule",
            title: rule.text,
            subtitle: RULE_SCOPE_LABELS[rule.scope] ?? rule.scope,
            href,
          }),
      });
    }

    // Entities loaded for active business
    if (loadedData && loadedData.businessId === activeBusinessId) {
      const contentsById = new Map(loadedData.contents.map((c) => [c.id, c]));

      for (const content of loadedData.contents) {
        const href = `/app/studio/${content.id}`;
        items.push({
          id: content.id,
          group: "content",
          title: content.title,
          subtitle: content.copy.caption || content.concept || content.kind,
          badge: CONTENT_STATUS_LABELS[content.status] ?? content.status,
          href,
          keywords: [
            content.kind,
            content.status,
            CONTENT_STATUS_LABELS[content.status] ?? "",
            content.concept ?? "",
            content.copy.caption ?? "",
            content.copy.hashtags.join(" "),
          ],
          icon: Clapperboard,
          onSelect: () =>
            navigateAndRemember({
              id: content.id,
              kind: "content",
              title: content.title,
              subtitle: CONTENT_STATUS_LABELS[content.status] ?? content.status,
              href,
            }),
        });
      }

      for (const rev of loadedData.revisions) {
        const parent = contentsById.get(rev.contentId);
        const title = parent ? `${parent.title} · v${rev.number}` : `Revisión v${rev.number}`;
        const href = `/app/studio/${rev.contentId}?rev=${rev.id}`;
        const overlayTexts = rev.editPlan?.overlays.map((o) => o.text) ?? [];
        const clipNotes = rev.editPlan?.clips.map((c) => c.note ?? "") ?? [];
        items.push({
          id: rev.id,
          group: "revision",
          title,
          subtitle: rev.feedback
            ? `Corrección: ${rev.feedback}`
            : `Revisión v${rev.number} · ${formatDateShort(rev.createdAt)}`,
          badge: REVISION_STATUS_LABELS[revisionSearchStatus(parent, rev)],
          href,
          keywords: [
            `v${rev.number}`,
            `revision ${rev.number}`,
            rev.feedback ?? "",
            rev.editPlan?.title ?? "",
            ...overlayTexts,
            ...clipNotes,
          ],
          icon: History,
          onSelect: () =>
            navigateAndRemember({
              id: rev.id,
              kind: "revision",
              title,
              subtitle: rev.feedback ?? `Revisión v${rev.number}`,
              href,
            }),
        });
      }

      for (const asset of loadedData.assets) {
        const href = `/app/studio?tab=inventory&asset=${asset.id}`;
        const desc = asset.analysis?.description;
        const moments = asset.analysis?.moments.map((m) => m.label) ?? [];
        items.push({
          id: asset.id,
          group: "asset",
          title: asset.fileName,
          subtitle: desc ?? `${asset.kind} · ${asset.location === "local" ? "Solo local" : "Nube"}`,
          badge: asset.analysis?.category ?? asset.kind,
          href,
          keywords: [
            asset.kind,
            desc ?? "",
            ...(asset.analysis?.tags ?? []),
            ...(asset.analysis?.people ?? []),
            ...(asset.analysis?.suggestedUses ?? []),
            ...moments,
          ],
          icon: FileVideo2,
          onSelect: () =>
            navigateAndRemember({
              id: asset.id,
              kind: "asset",
              title: asset.fileName,
              subtitle: desc ?? asset.kind,
              href,
            }),
        });
      }

      for (const camp of loadedData.campaigns) {
        const href = `/app/studio?campaign=${camp.id}`;
        items.push({
          id: camp.id,
          group: "campaign",
          title: camp.title,
          subtitle: camp.objective,
          badge: CAMPAIGN_STATUS_LABELS[camp.status] ?? camp.status,
          href,
          keywords: [camp.objective, camp.status, CAMPAIGN_STATUS_LABELS[camp.status] ?? ""],
          icon: FolderKanban,
          onSelect: () =>
            navigateAndRemember({
              id: camp.id,
              kind: "campaign",
              title: camp.title,
              subtitle: camp.objective,
              href,
            }),
        });
      }

      for (const ref of loadedData.styleReferences) {
        const title = referenceDisplayTitle(ref);
        const href = `/app/studio/styles/${ref.id}`;
        const statusLabel = STYLE_REFERENCE_STATUS_LABELS[ref.status] ?? ref.status;
        items.push({
          id: ref.id,
          group: "style",
          title,
          subtitle: ref.userBrief,
          badge: statusLabel,
          href,
          keywords: [
            "referencia",
            "estilo",
            title,
            ref.userBrief,
            ref.status,
            statusLabel,
            ref.source.kind === "link" ? ref.source.platform : ref.source.fileName,
            ref.visual?.summary ?? "",
          ],
          icon: Palette,
          onSelect: () =>
            navigateAndRemember({
              id: ref.id,
              kind: "style",
              title,
              subtitle: statusLabel,
              href,
            }),
        });
      }

      for (const entry of loadedData.calendar?.entries ?? []) {
        const parent = contentsById.get(entry.contentId);
        const title = `${parent?.title ?? entry.contentId} · ${entry.platform}`;
        const id = `${entry.contentId}:${entry.platform}:${entry.date}`;
        items.push({
          id,
          group: "calendar",
          title,
          subtitle: `${formatDateShort(entry.date)}${entry.note ? ` · ${entry.note}` : ""}`,
          badge: CALENDAR_STATUS_LABELS[entry.status] ?? entry.status,
          href: "/app/calendar",
          keywords: [
            entry.platform,
            entry.date,
            entry.status,
            entry.note ?? "",
            parent?.title ?? "",
          ],
          icon: CalendarDays,
          onSelect: () =>
            navigateAndRemember({
              id,
              kind: "calendar",
              title,
              subtitle: formatDateShort(entry.date),
              href: "/app/calendar",
            }),
        });
      }
    }

    return items;
  }, [
    activeBusinessId,
    activeRules,
    activeStyles,
    businesses,
    isMock,
    loadedData,
    navigateAndRemember,
    refreshAll,
    selectBusiness,
  ]);

  // Score, filter, and merge remote results
  const groupedResults = React.useMemo(() => {
    const trimmed = query.trim();
    const map = new Map<PaletteGroup, PaletteItem[]>();

    if (!trimmed) {
      // Empty query: show Recents, Quick Actions, and Pages
      if (recents.length > 0) {
        map.set(
          "recent",
          recents.map((rec) => ({
            id: `recent-${rec.kind}-${rec.id}`,
            group: "recent",
            title: rec.title,
            subtitle: rec.subtitle,
            href: rec.href,
            keywords: [],
            icon: Clock,
            onSelect: () => navigateAndRemember(rec),
          }))
        );
      }
      map.set(
        "actions",
        clientItems.filter((i) => i.group === "actions").slice(0, 5)
      );
      map.set(
        "pages",
        clientItems.filter((i) => i.group === "pages")
      );
      return map;
    }

    const dedup = new Map<string, PaletteItem>();

    // Score client items
    for (const item of clientItems) {
      const titleScore = scoreTextMatch(trimmed, item.title, 1.4);
      const subScore = scoreTextMatch(trimmed, item.subtitle, 1.0);
      const kwScore = item.keywords.reduce(
        (max, kw) => Math.max(max, scoreTextMatch(trimmed, kw, 0.9)),
        0
      );
      const score = Math.max(titleScore, subScore, kwScore);
      if (score > 0) {
        dedup.set(`${item.group}:${item.id}`, { ...item, score });
      }
    }

    // Merge remote API search hits (e.g., transcripts or inventory not loaded in client memory)
    for (const hit of remoteResults) {
      const key = `${hit.kind}:${hit.id}`;
      const existing = dedup.get(key);
      if (existing) {
        if (!existing.snippet && hit.snippet) {
          existing.snippet = hit.snippet;
        }
        existing.score = Math.max(existing.score ?? 0, hit.score);
        continue;
      }
      dedup.set(key, {
        id: hit.id,
        group: hit.kind,
        title: hit.title,
        subtitle: hit.subtitle,
        snippet: hit.snippet,
        badge: statusBadgeForResult(hit.kind, hit.status),
        href: hit.href,
        keywords: [],
        icon: iconForKind(hit.kind),
        score: hit.score,
        onSelect: () =>
          navigateAndRemember({
            id: hit.id,
            kind: hit.kind,
            title: hit.title,
            subtitle: hit.subtitle,
            href: hit.href,
          }),
      });
    }

    for (const group of GROUP_ORDER) {
      const list = [...dedup.values()]
        .filter((i) => i.group === group)
        .sort((a, b) => (b.score ?? 0) - (a.score ?? 0) || a.title.localeCompare(b.title))
        .slice(0, 8);
      if (list.length > 0) map.set(group, list);
    }

    return map;
  }, [clientItems, navigateAndRemember, query, recents, remoteResults]);

  const totalMatches = React.useMemo(() => {
    let count = 0;
    for (const list of groupedResults.values()) count += list.length;
    return count;
  }, [groupedResults]);

  const orderedGroupEntries = React.useMemo(() => {
    const keys: PaletteGroup[] = query.trim()
      ? GROUP_ORDER
      : ["recent", "actions", "pages"];
    return keys
      .map((key) => [key, groupedResults.get(key)] as const)
      .filter((entry): entry is readonly [PaletteGroup, PaletteItem[]] =>
        Boolean(entry[1] && entry[1].length > 0)
      );
  }, [groupedResults, query]);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-keyshortcuts="Control+K Meta+K /"
        className={cn(
          "inline-flex h-9 items-center gap-2 rounded-lg border border-input bg-secondary/50 px-2.5 sm:px-3 text-sm text-muted-foreground transition-[background-color,border-color,color] duration-150 ease-[var(--ease-out)] hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer",
          "w-9 justify-center sm:w-56 md:w-64 sm:justify-between"
        )}
      >
        <span className="inline-flex items-center gap-2 min-w-0">
          <Search aria-hidden="true" className="size-4 shrink-0" />
          {/* Visible label doubles as the accessible name (label-in-name); on
              narrow screens it stays available to assistive tech only. */}
          <span className="sr-only sm:not-sr-only sm:truncate sm:text-[13px]">Buscar…</span>
        </span>
        <kbd
          translate="no"
          className="hidden sm:inline-flex items-center gap-0.5 rounded border border-border bg-background px-1.5 py-0.5 font-mono text-[11px] font-medium text-muted-foreground shrink-0"
        >
          {isMac ? "⌘\u00A0K" : "Ctrl\u00A0K"}
        </kbd>
      </button>

      <CommandDialog
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) setQuery("");
        }}
        shouldFilter={false}
        title="Buscador global"
        description="Busca piezas, revisiones, reglas, medios del inventario, campañas o acciones rápidas."
      >
        <CommandInput
          placeholder="Buscar piezas, reglas, medios, campañas o acciones…"
          value={query}
          onValueChange={setQuery}
        />
        {searchingRemote && query.trim().length >= 2 ? (
          <div
            role="status"
            className="flex items-center gap-2 border-b border-border px-3 py-2 text-xs text-muted-foreground"
          >
            <Spinner className="size-3.5" />
            <span>Buscando en transcripciones e inventario…</span>
          </div>
        ) : null}

        <CommandList>
          {orderedGroupEntries.length === 0 && query.trim().length > 0 ? (
            <div className="flex flex-col items-center gap-3 px-6 py-8 text-center">
              <div className="flex size-10 items-center justify-center rounded-lg border border-border bg-muted text-muted-foreground">
                <Search aria-hidden="true" className="size-4" />
              </div>
              <div className="flex flex-col gap-1 max-w-sm">
                <p className="text-sm font-medium text-foreground">
                  No hay resultados para «{query.trim()}»
                </p>
                <p className="text-xs text-muted-foreground leading-relaxed text-pretty">
                  Prueba con otra palabra, busca por nombre de archivo (p. ej.{" "}
                  <code translate="no" className="font-mono text-foreground">
                    IMG_1810
                  </code>
                  ) o ejecuta una acción directa.
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    setQuery("");
                    router.push("/app/studio");
                  }}
                  className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-background px-3 text-xs font-medium text-foreground hover:bg-accent cursor-pointer"
                >
                  <Clapperboard aria-hidden="true" className="size-3.5" />
                  Ir al estudio de contenido
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    setQuery("");
                    router.push("/app/rules?new=1");
                  }}
                  className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-background px-3 text-xs font-medium text-foreground hover:bg-accent cursor-pointer"
                >
                  <Plus aria-hidden="true" className="size-3.5" />
                  Añadir regla
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    setQuery("");
                    router.push("/app/chat");
                  }}
                  className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-background px-3 text-xs font-medium text-foreground hover:bg-accent cursor-pointer"
                >
                  <MessageSquareText aria-hidden="true" className="size-3.5" />
                  Abrir Chat
                </button>
              </div>
            </div>
          ) : (
            orderedGroupEntries.map(([group, items], groupIdx) => (
              <React.Fragment key={group}>
                {groupIdx > 0 ? <CommandSeparator /> : null}
                <CommandGroup heading={GROUP_LABELS[group]}>
                  {items.map((item) => {
                    const Icon = item.icon;
                    return (
                      <CommandItem
                        key={`${group}:${item.id}`}
                        value={`${group}:${item.id}:${item.title}`}
                        onSelect={item.onSelect}
                        className="items-start gap-2.5 py-2.5"
                      >
                        <Icon
                          aria-hidden="true"
                          className="mt-0.5 size-4 shrink-0 text-muted-foreground"
                        />
                        <div className="flex flex-1 flex-col gap-0.5 min-w-0">
                          <div className="flex items-center gap-2 min-w-0">
                            <HighlightedText
                              text={item.title}
                              query={query}
                              className="truncate text-sm font-medium text-foreground"
                            />
                            {item.badge ? (
                              <span className="shrink-0 rounded-full border border-border bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                                {item.badge}
                              </span>
                            ) : null}
                          </div>
                          {item.subtitle ? (
                            <HighlightedText
                              text={item.subtitle}
                              query={query}
                              className="truncate text-xs text-muted-foreground"
                            />
                          ) : null}
                          {item.snippet && item.snippet !== item.subtitle ? (
                            <HighlightedText
                              text={item.snippet}
                              query={query}
                              className="truncate text-[11px] text-muted-foreground/90 italic"
                            />
                          ) : null}
                        </div>
                        {item.shortcut ? (
                          <CommandShortcut className="mt-0.5 font-mono text-[11px]">
                            {item.shortcut}
                          </CommandShortcut>
                        ) : null}
                      </CommandItem>
                    );
                  })}
                </CommandGroup>
              </React.Fragment>
            ))
          )}
        </CommandList>

        <div className="flex items-center justify-between gap-3 border-t border-border bg-muted/40 px-3 py-2 text-[11px] text-muted-foreground">
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1">
              <kbd className="rounded border border-border bg-background px-1 font-mono text-[10px]">
                ↑↓
              </kbd>
              Navegar
            </span>
            <span className="inline-flex items-center gap-1">
              <kbd className="rounded border border-border bg-background px-1 font-mono text-[10px]">
                ↵
              </kbd>
              Abrir
            </span>
            <span className="inline-flex items-center gap-1">
              <kbd className="rounded border border-border bg-background px-1 font-mono text-[10px]">
                Esc
              </kbd>
              Cerrar
            </span>
          </div>
          <span className="font-mono tabular-nums">
            {query.trim()
              ? `${totalMatches} ${totalMatches === 1 ? "resultado" : "resultados"}`
              : "Atajo: / o Ctrl K"}
          </span>
        </div>
      </CommandDialog>
    </>
  );
}
