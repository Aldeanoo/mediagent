"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  BarChart3,
  Bell,
  BookMarked,
  Building2,
  CalendarDays,
  Check,
  CheckCheck,
  ChevronsUpDown,
  Clapperboard,
  Globe,
  Laptop,
  LayoutDashboard,
  LogOut,
  MessageSquareText,
  Plus,
  RotateCcw,
  Settings,
} from "lucide-react";
import { toast } from "sonner";
import { Toaster, usesToastDock } from "@/components/ui/sonner";
import { useWorkspace } from "@/components/providers/workspace-provider";
import { GlobalSearch } from "@/components/global-search";
import { AssistantDrawer, AssistantDrawerProvider, AssistantTrigger, useAssistantDocked } from "@/components/assistant/assistant-drawer";
import {
  ErrorBanner,
  LoadingSkeleton,
  ToneBadge,
} from "@/components/studio/ui-primitives";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarRail,
  SidebarTrigger,
  useSidebar,
} from "@/components/ui/sidebar";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { resetMockState } from "@/lib/mock-store";
import { cn, formatDateShort } from "@/lib/utils";

interface NavItem {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

const NAV_GROUPS: Array<{ label: string; items: NavItem[] }> = [
  {
    label: "Estudio",
    items: [
      { href: "/app", label: "Panel", icon: LayoutDashboard },
      { href: "/app/studio", label: "Estudio de contenido", icon: Clapperboard },
      { href: "/app/rules", label: "Reglas del negocio", icon: BookMarked },
      { href: "/app/chat", label: "Chat", icon: MessageSquareText },
    ],
  },
  {
    label: "Publicación",
    items: [
      { href: "/app/calendar", label: "Calendario", icon: CalendarDays },
      { href: "/app/website", label: "Estudio web", icon: Globe },
      { href: "/app/analytics", label: "Analíticas", icon: BarChart3 },
    ],
  },
  {
    label: "Espacio",
    items: [{ href: "/app/settings", label: "Configuración", icon: Settings }],
  },
];

const ROUTE_LABELS: Array<{ prefix: string; label: string; exact?: boolean }> = [
  { prefix: "/app", label: "Panel", exact: true },
  { prefix: "/app/studio", label: "Estudio de contenido" },
  { prefix: "/app/rules", label: "Reglas del negocio" },
  { prefix: "/app/chat", label: "Chat" },
  { prefix: "/app/calendar", label: "Calendario" },
  { prefix: "/app/website", label: "Estudio web" },
  { prefix: "/app/analytics", label: "Analíticas" },
  { prefix: "/app/settings", label: "Configuración" },
];

function getInitials(name?: string): string {
  if (!name) return "MO";
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 1) return words[0]!.slice(0, 2).toUpperCase();
  return `${words[0]![0] ?? ""}${words[1]![0] ?? ""}`.toUpperCase();
}

function resolveBreadcrumbs(pathname: string): Array<{ label: string; href?: string }> {
  if (pathname === "/app") {
    return [{ label: "Panel" }];
  }
  if (pathname.startsWith("/app/studio/styles/")) {
    return [
      { label: "Estudio de contenido", href: "/app/studio" },
      { label: "Estilos", href: "/app/studio?tab=styles" },
      { label: "Referencia de estilo" },
    ];
  }
  if (pathname.startsWith("/app/studio/")) {
    return [
      { label: "Estudio de contenido", href: "/app/studio" },
      { label: "Revisión de pieza" },
    ];
  }
  const found = ROUTE_LABELS.find((item) =>
    item.exact ? pathname === item.prefix : pathname.startsWith(item.prefix)
  );
  return [{ label: found?.label ?? "Espacio" }];
}

function syncMeta(liveMode: string) {
  switch (liveMode) {
    case "realtime":
      return { label: "Tiempo real", dotClass: "bg-success" };
    case "mock":
      return { label: "Demostración", dotClass: "bg-primary" };
    case "offline":
      return { label: "Sin conexión", dotClass: "bg-destructive" };
    default:
      return { label: "Periódica", dotClass: "bg-warning" };
  }
}

function AppSidebar({
  pathname,
  onSignOut,
  onResetDemo,
}: {
  pathname: string;
  onSignOut: () => Promise<void>;
  onResetDemo: () => void;
}) {
  const router = useRouter();
  const {
    businesses,
    activeBusinessId,
    activeBundle,
    notifications,
    unreadCount,
    isMock,
    liveMode,
    userEmail,
    userName,
    selectBusiness,
    markNotificationRead,
  } = useWorkspace();
  const { isMobile, setOpenMobile, state } = useSidebar();
  const assistantDocked = useAssistantDocked();
  const [notifOpen, setNotifOpen] = React.useState(false);

  React.useEffect(() => {
    setNotifOpen(false);
  }, [pathname]);

  const activeBusiness = activeBundle?.business;
  const collapsed = state === "collapsed" && !isMobile;
  const sync = syncMeta(liveMode);
  const displayName = userName ?? (userEmail ? userEmail.split("@")[0] ?? "Usuario" : "Cuenta");
  const displayInitials = getInitials(userName ?? userEmail ?? "MO");

  const handleMarkAllRead = async () => {
    const unread = notifications.filter((n) => !n.read);
    await Promise.all(unread.map((n) => markNotificationRead(n.id)));
    toast.success("Todos los avisos marcados como leídos");
  };

  const isActiveNav = (href: string) => {
    if (href === "/app") return pathname === "/app";
    return pathname === href || pathname.startsWith(`${href}/`);
  };

  return (
    <Sidebar collapsible="icon" variant="sidebar">
      <SidebarHeader className="border-b border-sidebar-border">
        <SidebarMenu>
          <SidebarMenuItem>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <SidebarMenuButton
                  size="lg"
                  className="data-[state=open]:bg-sidebar-accent data-[state=open]:text-sidebar-accent-foreground"
                >
                  <Avatar className="size-8 rounded-lg">
                    <AvatarFallback className="rounded-lg bg-primary text-primary-foreground text-xs font-semibold">
                      {getInitials(activeBusiness?.name)}
                    </AvatarFallback>
                  </Avatar>
                  <div className="grid flex-1 text-left text-sm leading-tight min-w-0">
                    <span className="truncate font-semibold text-sidebar-foreground">
                      {activeBusiness?.name ?? "Marketing OS"}
                    </span>
                    <span className="truncate text-xs text-muted-foreground">
                      {activeBusiness?.isExample
                        ? "Negocio de ejemplo"
                        : activeBusiness?.languages
                          ? `Contenido en ${activeBusiness.languages.content.toUpperCase()}`
                          : "Sin negocio activo"}
                    </span>
                  </div>
                  <span className="sr-only">, cambiar de negocio</span>
                  <ChevronsUpDown aria-hidden="true" className="ml-auto size-4 text-muted-foreground" />
                </SidebarMenuButton>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                className="w-[--radix-dropdown-menu-trigger-width] min-w-60 rounded-lg"
                align="start"
                side={isMobile ? "bottom" : "right"}
                sideOffset={6}
              >
                <DropdownMenuLabel className="text-xs font-medium text-muted-foreground">
                  Negocios
                </DropdownMenuLabel>
                <DropdownMenuGroup>
                  {businesses.length === 0 ? (
                    <DropdownMenuItem disabled>Sin negocios todavía</DropdownMenuItem>
                  ) : (
                    businesses.map((biz) => {
                      const selected = biz.id === activeBusinessId;
                      return (
                        <DropdownMenuItem
                          key={biz.id}
                          onSelect={() => {
                            selectBusiness(biz.id);
                            if (isMobile) setOpenMobile(false);
                            toast.message(`Negocio activo: ${biz.name}`);
                          }}
                          className="gap-2.5 py-2"
                        >
                          <Avatar className="size-6 rounded-md">
                            <AvatarFallback className="rounded-md bg-secondary text-foreground text-[10px] font-semibold">
                              {getInitials(biz.name)}
                            </AvatarFallback>
                          </Avatar>
                          <div className="flex flex-1 flex-col min-w-0">
                            <span className="truncate text-sm font-medium">{biz.name}</span>
                            {biz.isExample ? (
                              <span className="text-[11px] text-muted-foreground">Ejemplo</span>
                            ) : null}
                          </div>
                          {selected ? (
                            <Check aria-hidden="true" className="ml-auto size-4 text-primary" />
                          ) : null}
                        </DropdownMenuItem>
                      );
                    })
                  )}
                </DropdownMenuGroup>
                <DropdownMenuSeparator />
                <DropdownMenuGroup>
                  <DropdownMenuItem asChild className="gap-2 py-2 font-medium text-primary focus:text-primary">
                    <Link
                      href="/onboarding"
                      onClick={() => {
                        if (isMobile) setOpenMobile(false);
                      }}
                    >
                      <Plus aria-hidden="true" />
                      <span>Nuevo negocio</span>
                    </Link>
                  </DropdownMenuItem>
                </DropdownMenuGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>

      <SidebarContent>
        {NAV_GROUPS.map((group) => (
          <SidebarGroup key={group.label}>
            <SidebarGroupLabel>{group.label}</SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                {group.items
                  .filter((item) => !(assistantDocked && item.href === "/app/chat"))
                  .map((item) => {
                  const Icon = item.icon;
                  const active = isActiveNav(item.href);
                  return (
                    <SidebarMenuItem key={item.href}>
                      <SidebarMenuButton
                        asChild
                        isActive={active}
                        tooltip={item.label}
                      >
                        <Link
                          href={item.href}
                          aria-current={active ? "page" : undefined}
                          onClick={() => {
                            if (isMobile) setOpenMobile(false);
                          }}
                        >
                          <Icon aria-hidden="true" />
                          <span>{item.label}</span>
                        </Link>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  );
                })}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        ))}
      </SidebarContent>

      <SidebarFooter className="border-t border-sidebar-border gap-2 p-2">
        {/* Sync status + Demo badge */}
        <Tooltip open={collapsed ? undefined : false}>
          <TooltipTrigger asChild>
            <div
              tabIndex={collapsed ? 0 : undefined}
              className={cn(
                "flex items-center justify-between gap-2 rounded-md px-2 py-1.5 text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring",
                collapsed && "justify-center px-0 size-8 mx-auto"
              )}
              aria-label={`Sincronía: ${sync.label}`}
            >
              <span className="inline-flex items-center gap-2 min-w-0">
                <span
                  aria-hidden="true"
                  className={cn("size-2 rounded-full shrink-0", sync.dotClass)}
                />
                {!collapsed ? (
                  <span className="truncate font-medium text-sidebar-foreground">
                    {liveMode === "mock" ? "Sincronía" : sync.label}
                  </span>
                ) : null}
              </span>
              {!collapsed && isMock ? (
                <ToneBadge tone="primary" className="px-2 py-0 text-[11px]">
                  Demostración
                </ToneBadge>
              ) : !collapsed ? (
                <span className="text-[11px] text-muted-foreground shrink-0">
                  Sincronía
                </span>
              ) : null}
            </div>
          </TooltipTrigger>
          <TooltipContent side="right" sideOffset={8}>
            Sincronía: {sync.label}
            {isMock ? " · Modo demostración" : ""}
          </TooltipContent>
        </Tooltip>

        <Separator className="bg-sidebar-border" />

        {/* User profile menu + Notifications bell */}
        <div
          className={cn(
            "flex items-center gap-1.5",
            collapsed && "flex-col gap-1.5"
          )}
        >
          {/* Notifications Popover */}
          <Popover open={notifOpen} onOpenChange={setNotifOpen}>
            <Tooltip>
              <TooltipTrigger asChild>
                <PopoverTrigger asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={
                      unreadCount > 0
                        ? `Notificaciones, ${unreadCount} sin leer`
                        : "Notificaciones"
                    }
                    className={cn(
                      "relative size-9 shrink-0 text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
                      !collapsed && "order-2"
                    )}
                  >
                    <Bell aria-hidden="true" className="size-4" />
                    {unreadCount > 0 ? (
                      <span
                        aria-hidden="true"
                        className="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 font-mono text-[10px] font-semibold text-primary-foreground tabular-nums"
                      >
                        {unreadCount}
                      </span>
                    ) : null}
                  </Button>
                </PopoverTrigger>
              </TooltipTrigger>
              <TooltipContent side={collapsed ? "right" : "top"} sideOffset={8}>
                {unreadCount > 0
                  ? `Notificaciones (${unreadCount} sin leer)`
                  : "Notificaciones"}
              </TooltipContent>
            </Tooltip>
            <PopoverContent
              side={isMobile ? "top" : "right"}
              align="end"
              sideOffset={10}
              collisionPadding={12}
              className="w-[min(360px,calc(100vw-2rem))] p-0 overflow-hidden overscroll-contain"
            >
              <div className="flex items-center justify-between gap-2 px-4 py-3">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="font-sans text-sm font-semibold text-foreground">
                    Avisos del estudio
                  </span>
                  <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                    {unreadCount > 0 ? `${unreadCount} sin leer` : "Al día"}
                  </span>
                </div>
                {unreadCount > 0 ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => void handleMarkAllRead()}
                    className="h-7 px-2 text-xs"
                  >
                    <CheckCheck aria-hidden="true" data-icon="inline-start" />
                    Marcar todo
                  </Button>
                ) : null}
              </div>
              <Separator />
              <ScrollArea className="max-h-80">
                {notifications.length === 0 ? (
                  <div className="p-6 text-center text-xs text-muted-foreground">
                    Todavía no hay avisos para este negocio.
                  </div>
                ) : (
                  <div className="flex flex-col divide-y divide-border">
                    {notifications.map((ntf) => (
                      <button
                        key={ntf.id}
                        type="button"
                        onClick={() => {
                          void markNotificationRead(ntf.id);
                          setNotifOpen(false);
                          if (isMobile) setOpenMobile(false);
                          if (ntf.link) router.push(ntf.link);
                        }}
                        className={cn(
                          "w-full text-left px-4 py-3 transition-colors duration-150 ease-out hover:bg-accent/70 cursor-pointer flex flex-col gap-1",
                          !ntf.read && "bg-primary-soft/60"
                        )}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="text-sm font-medium text-foreground leading-snug">
                            {ntf.title}
                          </span>
                          {!ntf.read ? (
                            <span
                              aria-hidden="true"
                              className="mt-1.5 size-2 shrink-0 rounded-full bg-primary"
                            />
                          ) : null}
                        </div>
                        <p className="text-xs text-muted-foreground leading-relaxed text-pretty">
                          {ntf.body}
                        </p>
                        <span className="font-mono text-[11px] text-muted-foreground tabular-nums pt-0.5">
                          {formatDateShort(ntf.createdAt)}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </ScrollArea>
            </PopoverContent>
          </Popover>

          {/* User Account DropdownMenu */}
          {userEmail || isMock ? (
            <SidebarMenu className={cn("min-w-0", !collapsed && "flex-1 order-1")}>
              <SidebarMenuItem>
                {/* Non-modal: a modal menu aria-hides the whole app shell, which
                    leaves focusable content under aria-hidden (axe aria-hidden-focus). */}
                <DropdownMenu modal={false}>
                  <Tooltip open={collapsed ? undefined : false}>
                    <TooltipTrigger asChild>
                      <DropdownMenuTrigger asChild>
                        <SidebarMenuButton
                          size="lg"
                          className="data-[state=open]:bg-sidebar-accent data-[state=open]:text-sidebar-accent-foreground"
                        >
                          {/* Name = hidden prefix + visible text, so it satisfies label-in-name. */}
                          <span className="sr-only">Menú de usuario:</span>
                          <Avatar className="size-8 rounded-lg shrink-0">
                            <AvatarFallback className="rounded-lg bg-secondary border border-border text-foreground text-xs font-semibold">
                              {displayInitials}
                            </AvatarFallback>
                          </Avatar>
                          <div className="grid flex-1 text-left text-xs leading-tight min-w-0">
                            <span className="truncate font-semibold text-sidebar-foreground">
                              {displayName}
                            </span>
                            <span
                              translate="no"
                              className="truncate text-[11px] text-muted-foreground"
                            >
                              {userEmail ?? "demo@fuocolento.example"}
                            </span>
                          </div>
                          <ChevronsUpDown
                            aria-hidden="true"
                            className="ml-auto size-4 shrink-0 text-muted-foreground"
                          />
                        </SidebarMenuButton>
                      </DropdownMenuTrigger>
                    </TooltipTrigger>
                    <TooltipContent side="right" sideOffset={8}>
                      {displayName} · {userEmail ?? "demo@fuocolento.example"}
                    </TooltipContent>
                  </Tooltip>
                  <DropdownMenuContent
                    className="w-60 rounded-lg"
                    side={isMobile ? "top" : "right"}
                    align="end"
                    sideOffset={10}
                    collisionPadding={12}
                  >
                    <DropdownMenuLabel className="p-2 font-normal">
                      <div className="flex items-center gap-2.5 text-left">
                        <Avatar className="size-8 rounded-lg shrink-0">
                          <AvatarFallback className="rounded-lg bg-secondary border border-border text-foreground text-xs font-semibold">
                            {displayInitials}
                          </AvatarFallback>
                        </Avatar>
                        <div className="grid flex-1 min-w-0 leading-tight">
                          <span className="truncate text-sm font-semibold text-foreground">
                            {displayName}
                          </span>
                          <span
                            translate="no"
                            className="truncate text-xs text-muted-foreground"
                          >
                            {userEmail ?? "demo@fuocolento.example"}
                          </span>
                        </div>
                      </div>
                    </DropdownMenuLabel>
                    <DropdownMenuSeparator />
                    <DropdownMenuGroup>
                      <DropdownMenuItem asChild>
                        <Link
                          href="/app/settings"
                          onClick={() => {
                            if (isMobile) setOpenMobile(false);
                          }}
                        >
                          <Settings aria-hidden="true" />
                          <span>Configuración</span>
                        </Link>
                      </DropdownMenuItem>
                      <DropdownMenuItem asChild>
                        <Link
                          href="/app/settings?tab=profile"
                          onClick={() => {
                            if (isMobile) setOpenMobile(false);
                          }}
                        >
                          <Building2 aria-hidden="true" />
                          <span>Gestión del negocio</span>
                        </Link>
                      </DropdownMenuItem>
                      <DropdownMenuItem asChild>
                        <Link
                          href="/app/settings?tab=devices"
                          onClick={() => {
                            if (isMobile) setOpenMobile(false);
                          }}
                        >
                          <Laptop aria-hidden="true" />
                          <span>Dispositivos</span>
                        </Link>
                      </DropdownMenuItem>
                    </DropdownMenuGroup>
                    <DropdownMenuSeparator />
                    <DropdownMenuGroup>
                      {isMock ? (
                        <DropdownMenuItem
                          onSelect={() => {
                            onResetDemo();
                            if (isMobile) setOpenMobile(false);
                          }}
                        >
                          <RotateCcw aria-hidden="true" />
                          <span>Restaurar demo</span>
                        </DropdownMenuItem>
                      ) : null}
                      <DropdownMenuItem
                        variant="destructive"
                        onSelect={() => {
                          if (isMobile) setOpenMobile(false);
                          void onSignOut();
                        }}
                      >
                        <LogOut aria-hidden="true" />
                        <span>Cerrar sesión</span>
                      </DropdownMenuItem>
                    </DropdownMenuGroup>
                  </DropdownMenuContent>
                </DropdownMenu>
              </SidebarMenuItem>
            </SidebarMenu>
          ) : (
            <div className={cn("flex-1 min-w-0", collapsed && "hidden")}>
              <Button variant="outline" size="sm" className="w-full" asChild>
                <Link href="/auth/login">Iniciar sesión</Link>
              </Button>
            </div>
          )}
        </div>
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const {
    activeBusinessId,
    activeBundle,
    authChecked,
    authenticated,
    loading,
    error,
    isMock,
    refreshAll,
    signOut,
  } = useWorkspace();

  const activeBusiness = activeBundle?.business;
  const crumbs = resolveBreadcrumbs(pathname);
  const fluid = ["/app", "/app/settings", "/app/studio", "/app/website", "/app/rules", "/app/calendar", "/app/analytics"].includes(pathname);
  // The chat takes the whole area under the top bar, without page padding or a max width.
  const fullScreen = pathname === "/app/chat";

  const handleResetDemo = () => {
    resetMockState();
    void refreshAll();
    toast.success("Datos de demostración restaurados");
  };

  const handleSignOut = async () => {
    await signOut();
    router.push("/auth/login");
  };

  if (!isMock && fullScreen && !authenticated) {
    return <main className="flex h-dvh min-h-72 flex-col">{children}</main>;
  }

  if (!isMock && (!authChecked || (!authenticated && !error))) {
    return (
      <div className="min-h-dvh flex items-center justify-center bg-background text-foreground px-4">
        <p role="status" className="text-sm text-muted-foreground">
          Comprobando sesión…
        </p>
      </div>
    );
  }

  const dockedToasts = usesToastDock(pathname);
  // These routes pin the shell to the viewport and scroll inside it.
  const viewportHeight = dockedToasts || fullScreen;

  return (
    <AssistantDrawerProvider>
    <SidebarProvider>
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-primary focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-primary-foreground"
      >
        Saltar al contenido principal
      </a>
      <AppSidebar
        pathname={pathname}
        onSignOut={handleSignOut}
        onResetDemo={handleResetDemo}
      />

      <SidebarInset className={cn("min-w-0 bg-background", viewportHeight && "h-dvh overflow-clip")}>
        <div className={cn("flex min-w-0 flex-1 flex-col", viewportHeight && "min-h-0 overflow-y-auto scroll-pt-14")}>
          {/* Discreet demo banner */}
          {isMock ? (
            <div
              role="status"
              className="border-b border-border bg-secondary/70 px-4 py-1.5 text-xs text-muted-foreground"
            >
              <div className={cn("mx-auto flex w-full flex-wrap items-center justify-between gap-2", !fluid && !fullScreen && "max-w-6xl")}>
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  <span
                    aria-hidden="true"
                    className="size-1.5 rounded-full bg-primary shrink-0"
                  />
                  <span className="font-medium text-foreground">Modo demostración</span>
                  <span className="hidden sm:inline text-muted-foreground">
                    · Datos locales de Fuoco Lento guardados en este navegador.
                  </span>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleResetDemo}
                  className="h-7 px-2.5 text-xs shrink-0"
                >
                  <RotateCcw aria-hidden="true" data-icon="inline-start" />
                  Restaurar demo
                </Button>
              </div>
            </div>
          ) : null}

          {/* Sticky top header with SidebarTrigger, Breadcrumb, and Global Search */}
          <header className="sticky top-0 z-20 flex h-14 shrink-0 items-center justify-between gap-3 border-b border-border bg-background/95 px-4 backdrop-blur-xs lg:px-6">
            <div className="flex items-center gap-2 min-w-0 flex-1">
              <SidebarTrigger className="-ml-1 shrink-0" aria-label="Alternar barra lateral" />
              <Separator orientation="vertical" className="h-4 shrink-0" />
              <Breadcrumb className="min-w-0">
                <BreadcrumbList className="flex-nowrap">
                  {activeBusiness ? (
                    <>
                      <BreadcrumbItem className="hidden sm:inline-flex min-w-0">
                        <BreadcrumbLink asChild>
                          <Link
                            href="/app"
                            className="truncate max-w-[180px] font-medium text-muted-foreground hover:text-foreground"
                          >
                            {activeBusiness.name}
                          </Link>
                        </BreadcrumbLink>
                      </BreadcrumbItem>
                      <BreadcrumbSeparator className="hidden sm:block" />
                    </>
                  ) : null}
                  {crumbs.map((crumb, idx) => {
                    const isLast = idx === crumbs.length - 1;
                    return (
                      <React.Fragment key={crumb.label}>
                        <BreadcrumbItem className="min-w-0">
                          {isLast || !crumb.href ? (
                            <BreadcrumbPage className="truncate font-medium text-foreground">
                              {crumb.label}
                            </BreadcrumbPage>
                          ) : (
                            <BreadcrumbLink asChild>
                              <Link href={crumb.href} className="truncate">
                                {crumb.label}
                              </Link>
                            </BreadcrumbLink>
                          )}
                        </BreadcrumbItem>
                        {!isLast ? <BreadcrumbSeparator /> : null}
                      </React.Fragment>
                    );
                  })}
                </BreadcrumbList>
              </Breadcrumb>
            </div>

            <div className="flex items-center gap-2.5 shrink-0">
              <GlobalSearch />
              <AssistantTrigger />
              {activeBusiness?.languages ? (
                <div className="hidden lg:flex items-center gap-2 text-xs text-muted-foreground">
                  {activeBusiness.isExample ? (
                    <ToneBadge tone="warning">Ejemplo</ToneBadge>
                  ) : null}
                  <span className="whitespace-nowrap">
                    Contenido en{" "}
                    <span
                      translate="no"
                      className="font-mono font-medium uppercase text-foreground"
                    >
                      {activeBusiness.languages.content}
                    </span>
                  </span>
                </div>
              ) : null}
            </div>
          </header>

          {/* Main view container */}
          <main
            id="main-content"
            tabIndex={-1}
            className={cn(
              "flex-1 min-w-0 outline-none",
              // The minimum height lets very short viewports scroll instead of clipping the composer.
              fullScreen ? "flex min-h-72 flex-col" : "px-4 py-6 sm:px-6 lg:px-8",
              fluid && "workspace-fluid @container 2xl:px-10",
            )}
          >
            <div
              key={activeBusinessId ?? "no-business"}
              className={cn("mx-auto w-full", fullScreen ? "flex min-h-0 flex-1 flex-col" : !fluid && "max-w-6xl")}
            >
              {error && pathname !== "/app" ? (
                <ErrorBanner
                  message={error}
                  onRetry={() => void refreshAll()}
                  className={fullScreen ? "m-4 w-auto shrink-0" : "mb-6"}
                />
              ) : null}
              {loading && activeBusinessId && !activeBundle ? (
                <LoadingSkeleton rows={3} className={fullScreen ? "p-4" : undefined} />
              ) : (
                children
              )}
            </div>
          </main>
        </div>
        {dockedToasts ? (
          <div className="workspace-toast-dock shrink-0">
            <Toaster position="bottom-right" visibleToasts={1} />
          </div>
        ) : null}
      </SidebarInset>
      <AssistantDrawer />
    </SidebarProvider>
    </AssistantDrawerProvider>
  );
}
