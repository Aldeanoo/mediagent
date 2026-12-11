"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  BarChart3,
  Bell,
  BookMarked,
  CalendarDays,
  ChevronDown,
  Clapperboard,
  Globe,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquareText,
  Plus,
  RotateCcw,
  Settings,
  X,
} from "lucide-react";
import { useWorkspace } from "@/components/providers/workspace-provider";
import { ErrorBanner, LoadingSkeleton } from "@/components/studio/ui-primitives";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { resetMockState } from "@/lib/mock-store";
import { cn, formatDateShort } from "@/lib/utils";

interface NavItem {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

const NAV_ITEMS: NavItem[] = [
  { href: "/app", label: "Panel", icon: LayoutDashboard },
  { href: "/app/studio", label: "Content Studio", icon: Clapperboard },
  { href: "/app/rules", label: "Reglas del negocio", icon: BookMarked },
  { href: "/app/chat", label: "Chat", icon: MessageSquareText },
  { href: "/app/calendar", label: "Calendario", icon: CalendarDays },
  { href: "/app/website", label: "Website Studio", icon: Globe },
  { href: "/app/analytics", label: "Analíticas", icon: BarChart3 },
  { href: "/app/settings", label: "Configuración", icon: Settings },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const {
    businesses,
    activeBusinessId,
    activeBundle,
    notifications,
    unreadCount,
    authChecked,
    authenticated,
    loading,
    error,
    isMock,
    liveMode,
    userEmail,
    selectBusiness,
    refreshAll,
    markNotificationRead,
    signOut,
  } = useWorkspace();

  const [mobileMenuOpen, setMobileMenuOpen] = React.useState(false);
  const [notifOpen, setNotifOpen] = React.useState(false);
  const notifRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    setMobileMenuOpen(false);
    setNotifOpen(false);
  }, [pathname]);

  React.useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
    }
    function handleKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setNotifOpen(false);
        setMobileMenuOpen(false);
      }
    }
    if (notifOpen || mobileMenuOpen) {
      document.addEventListener("mousedown", handleOutside);
      document.addEventListener("keydown", handleKey);
      return () => {
        document.removeEventListener("mousedown", handleOutside);
        document.removeEventListener("keydown", handleKey);
      };
    }
  }, [notifOpen, mobileMenuOpen]);

  const activeBusiness = activeBundle?.business;

  const isActiveNav = (href: string) => {
    if (href === "/app") return pathname === "/app";
    return pathname === href || pathname.startsWith(`${href}/`);
  };

  const handleResetDemo = () => {
    resetMockState();
    void refreshAll();
  };

  const handleSignOut = async () => {
    await signOut();
    router.push("/auth/login");
  };

  if (!isMock && (!authChecked || (!authenticated && !error))) {
    return (
      <div className="min-h-dvh flex items-center justify-center bg-canvas text-ink px-4">
        <p className="text-sm text-ink-muted">Comprobando sesión…</p>
      </div>
    );
  }

  return (
    <div className="min-h-dvh flex flex-col bg-canvas text-ink overflow-x-clip">
      {isMock ? (
        <div
          role="status"
          className="border-b border-[#e5c1b9] bg-accent-soft/80 px-4 py-1.5 text-xs text-ink"
        >
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <Badge variant="accent" className="bg-panel shrink-0">
                Datos de demostración
              </Badge>
              <span className="text-ink-muted leading-snug">
                Entorno local de ejemplo · los cambios se guardan solo en este navegador.
              </span>
            </div>
            <button
              type="button"
              onClick={handleResetDemo}
              className="inline-flex h-7 items-center gap-1.5 rounded-md border border-[#d9afa6] bg-panel px-2.5 text-xs font-medium text-ink hover:bg-muted transition-colors cursor-pointer shrink-0"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Restaurar demo
            </button>
          </div>
        </div>
      ) : null}

      <div className="flex flex-1 min-w-0">
        {/* Desktop Sidebar */}
        <aside className="hidden lg:flex lg:w-60 lg:shrink-0 lg:flex-col border-r border-border bg-muted/40">
          <div className="flex h-14 items-center px-4 border-b border-border">
            <Link
              href="/app"
              className="flex items-center gap-2.5 font-sans text-sm font-semibold tracking-[-0.01em] text-ink"
            >
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-accent text-xs font-bold text-white">
                M
              </span>
              <span>Marketing OS</span>
            </Link>
          </div>

          <div className="p-3.5 border-b border-border space-y-2.5">
            <label
              htmlFor="desktop-biz-select"
              className="block text-[11px] font-medium uppercase tracking-[0.06em] text-ink-subtle"
            >
              Negocio activo
            </label>
            <div className="relative">
              <select
                id="desktop-biz-select"
                value={activeBusinessId ?? ""}
                onChange={(e) => selectBusiness(e.target.value)}
                disabled={businesses.length === 0}
                className="h-9 w-full min-w-0 appearance-none rounded-lg border border-border bg-panel pl-2.5 pr-8 text-sm font-medium text-ink transition-colors hover:border-ink-subtle/50 focus:border-accent disabled:opacity-60"
              >
                {businesses.length === 0 ? (
                  <option value="">Sin negocios todavía</option>
                ) : (
                  businesses.map((biz) => (
                    <option key={biz.id} value={biz.id}>
                      {biz.name}
                    </option>
                  ))
                )}
              </select>
              <ChevronDown
                aria-hidden="true"
                className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-muted"
              />
            </div>

            <div className="flex items-center justify-between gap-2 pt-0.5">
              {activeBusiness?.isExample ? (
                <Badge variant="warn">Ejemplo</Badge>
              ) : (
                <span className="text-xs text-ink-subtle font-mono truncate">
                  {activeBusiness?.slug ?? "—"}
                </span>
              )}
              <Link
                href="/onboarding"
                className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-medium text-accent hover:bg-accent-soft/70 hover:text-accent-hover transition-colors shrink-0"
              >
                <Plus className="h-3.5 w-3.5" />
                Nuevo negocio
              </Link>
            </div>
          </div>

          <nav aria-label="Navegación principal" className="flex-1 p-2.5 space-y-0.5">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = isActiveNav(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "relative flex h-9 items-center gap-2.5 rounded-lg px-2.5 text-sm font-medium transition-colors",
                    active
                      ? "bg-panel text-ink border border-border shadow-2xs"
                      : "border border-transparent text-ink-muted hover:bg-panel/60 hover:text-ink"
                  )}
                >
                  <Icon
                    className={cn(
                      "h-4 w-4 shrink-0",
                      active ? "text-accent" : "text-ink-subtle"
                    )}
                  />
                  <span className="truncate">{item.label}</span>
                </Link>
              );
            })}
          </nav>

          <div className="p-3.5 border-t border-border space-y-2.5 text-xs">
            <div className="flex items-center justify-between gap-2 text-ink-muted">
              <span>Sincronía</span>
              <span className="inline-flex items-center gap-1.5 font-medium text-ink">
                <span
                  aria-hidden="true"
                  className={cn(
                    "h-1.5 w-1.5 rounded-full",
                    liveMode === "realtime"
                      ? "bg-ok"
                      : liveMode === "mock"
                        ? "bg-accent"
                        : "bg-ink-subtle"
                  )}
                />
                {liveMode === "realtime"
                  ? "Tiempo real"
                  : liveMode === "mock"
                    ? "Demostración"
                    : "Periódica"}
              </span>
            </div>
            {isMock ? null : userEmail ? (
              <div className="flex items-center justify-between gap-2 pt-2 border-t border-border/80">
                <span className="truncate text-ink-muted" title={userEmail}>
                  {userEmail}
                </span>
                <button
                  type="button"
                  onClick={handleSignOut}
                  title="Cerrar sesión"
                  className="inline-flex items-center gap-1 text-ink-muted hover:text-ink cursor-pointer shrink-0"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  Salir
                </button>
              </div>
            ) : (
              <Link
                href="/auth/login"
                className="block text-center rounded-lg border border-border bg-panel py-1.5 font-medium text-ink hover:bg-muted transition-colors"
              >
                Iniciar sesión
              </Link>
            )}
          </div>
        </aside>

        {/* Main column */}
        <div className="flex flex-1 flex-col min-w-0">
          {/* Top bar */}
          <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b border-border bg-canvas/95 px-4 sm:px-6 backdrop-blur-xs">
            <div className="flex items-center gap-2.5 min-w-0 flex-1">
              <button
                type="button"
                aria-label="Abrir menú de navegación"
                onClick={() => setMobileMenuOpen(true)}
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-border bg-panel text-ink hover:bg-muted transition-colors lg:hidden cursor-pointer"
              >
                <Menu className="h-4 w-4" />
              </button>

              {/* Mobile compact business selector */}
              <div className="flex items-center gap-2 min-w-0 flex-1 lg:hidden">
                <div className="relative min-w-0 flex-1 max-w-[230px]">
                  <select
                    aria-label="Seleccionar negocio"
                    value={activeBusinessId ?? ""}
                    onChange={(e) => selectBusiness(e.target.value)}
                    disabled={businesses.length === 0}
                    className="h-9 w-full appearance-none truncate rounded-lg border border-border bg-panel pl-2.5 pr-7 text-sm font-medium text-ink focus:border-accent"
                  >
                    {businesses.length === 0 ? (
                      <option value="">Sin negocios</option>
                    ) : (
                      businesses.map((biz) => (
                        <option key={biz.id} value={biz.id}>
                          {biz.name}
                        </option>
                      ))
                    )}
                  </select>
                  <ChevronDown
                    aria-hidden="true"
                    className="pointer-events-none absolute right-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-muted"
                  />
                </div>
                {activeBusiness?.isExample ? (
                  <Badge variant="warn" className="hidden xs:inline-flex shrink-0">
                    Ejemplo
                  </Badge>
                ) : null}
              </div>

              {/* Desktop context breadcrumb */}
              <div className="hidden lg:flex items-center gap-2.5 min-w-0">
                <span className="font-sans text-sm font-semibold text-ink truncate">
                  {activeBusiness?.name ?? "Tu espacio de marketing"}
                </span>
                {activeBusiness?.isExample ? <Badge variant="warn">Ejemplo</Badge> : null}
                {activeBusiness?.languages ? (
                  <>
                    <span aria-hidden="true" className="h-3.5 w-px bg-border" />
                    <span className="text-xs text-ink-muted whitespace-nowrap">
                      Contenido en{" "}
                      <span className="font-mono font-medium uppercase text-ink">
                        {activeBusiness.languages.content}
                      </span>
                    </span>
                  </>
                ) : null}
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {/* Notification Bell */}
              <div className="relative" ref={notifRef}>
                <button
                  type="button"
                  aria-label="Notificaciones"
                  aria-expanded={notifOpen}
                  aria-haspopup="dialog"
                  onClick={() => setNotifOpen((prev) => !prev)}
                  className="relative inline-flex h-9 w-9 items-center justify-center rounded-lg border border-border bg-panel text-ink hover:bg-muted transition-colors cursor-pointer"
                >
                  <Bell className="h-4 w-4" />
                  {unreadCount > 0 ? (
                    <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-accent px-1 font-mono text-[10px] font-semibold text-white">
                      {unreadCount}
                    </span>
                  ) : null}
                </button>

                {notifOpen ? (
                  <div
                    role="dialog"
                    aria-label="Notificaciones recientes"
                    className="absolute right-0 mt-2 w-[min(360px,calc(100vw-2rem))] rounded-xl border border-border bg-panel shadow-md overflow-hidden z-40"
                  >
                    <div className="flex items-center justify-between border-b border-border px-4 py-3">
                      <span className="font-sans text-sm font-semibold text-ink">
                        Avisos del estudio
                      </span>
                      <span className="font-mono text-[11px] text-ink-muted tabular-nums">
                        {unreadCount > 0 ? `${unreadCount} sin leer` : "Al día"}
                      </span>
                    </div>
                    <div className="max-h-96 overflow-y-auto divide-y divide-border">
                      {notifications.length === 0 ? (
                        <p className="p-4 text-sm text-ink-muted">
                          Todavía no hay avisos para este negocio.
                        </p>
                      ) : (
                        notifications.map((ntf) => (
                          <button
                            key={ntf.id}
                            type="button"
                            onClick={() => {
                              void markNotificationRead(ntf.id);
                              setNotifOpen(false);
                              if (ntf.link) router.push(ntf.link);
                            }}
                            className={cn(
                              "w-full text-left px-4 py-3 transition-colors hover:bg-muted/60 cursor-pointer",
                              !ntf.read && "bg-accent-soft/35"
                            )}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <span className="text-sm font-medium text-ink leading-snug">
                                {ntf.title}
                              </span>
                              {!ntf.read ? (
                                <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-accent" />
                              ) : null}
                            </div>
                            <p className="mt-1 text-xs text-ink-muted leading-relaxed">
                              {ntf.body}
                            </p>
                            <span className="mt-1.5 block font-mono text-[11px] text-ink-subtle">
                              {formatDateShort(ntf.createdAt)}
                            </span>
                          </button>
                        ))
                      )}
                    </div>
                  </div>
                ) : null}
              </div>
            </div>
          </header>

          {/* Content */}
          <main className="flex-1 min-w-0 px-4 py-6 sm:px-6 lg:px-8">
            <div key={activeBusinessId ?? "no-business"} className="mx-auto w-full max-w-6xl">
              {error && pathname !== "/app" ? (
                <ErrorBanner
                  message={error}
                  onRetry={() => void refreshAll()}
                  className="mb-5"
                />
              ) : null}
              {loading && activeBusinessId && !activeBundle ? (
                <LoadingSkeleton rows={3} />
              ) : (
                children
              )}
            </div>
          </main>
        </div>
      </div>

      {/* Mobile navigation drawer */}
      {mobileMenuOpen ? (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-ink/40"
            onClick={() => setMobileMenuOpen(false)}
            aria-hidden="true"
          />
          <div
            role="dialog"
            aria-label="Menú de navegación"
            className="relative z-10 flex w-72 max-w-[85vw] flex-col bg-canvas border-r border-border shadow-lg"
          >
            <div className="flex h-14 items-center justify-between px-4 border-b border-border">
              <Link
                href="/app"
                className="flex items-center gap-2 font-sans text-sm font-semibold text-ink"
              >
                <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-accent text-xs font-bold text-white">
                  M
                </span>
                Marketing OS
              </Link>
              <button
                type="button"
                aria-label="Cerrar menú"
                onClick={() => setMobileMenuOpen(false)}
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-border bg-panel text-ink cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {activeBusiness ? (
              <div className="px-4 py-3 border-b border-border bg-muted/40 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs font-medium text-ink truncate">
                    {activeBusiness.name}
                  </p>
                  <p className="text-[11px] text-ink-muted">
                    Contenido en {activeBusiness.languages.content.toUpperCase()}
                  </p>
                </div>
                {activeBusiness.isExample ? <Badge variant="warn">Ejemplo</Badge> : null}
              </div>
            ) : null}

            <nav aria-label="Menú móvil" className="flex-1 overflow-y-auto p-3 space-y-0.5">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = isActiveNav(item.href);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "flex h-10 items-center gap-2.5 rounded-lg px-3 text-sm font-medium transition-colors",
                      active
                        ? "bg-panel text-ink border border-border"
                        : "border border-transparent text-ink-muted hover:bg-muted"
                    )}
                  >
                    <Icon
                      className={cn(
                        "h-4 w-4 shrink-0",
                        active ? "text-accent" : "text-ink-subtle"
                      )}
                    />
                    <span className="truncate">{item.label}</span>
                  </Link>
                );
              })}
            </nav>

            <div className="border-t border-border p-3.5 space-y-2">
              <Button variant="primary" size="sm" className="w-full h-9" asChild>
                <Link href="/onboarding">
                  <Plus className="h-4 w-4" />
                  Nuevo negocio
                </Link>
              </Button>
              {isMock ? null : userEmail ? (
                <Button variant="outline" size="sm" className="w-full h-9" onClick={handleSignOut}>
                  <LogOut className="h-4 w-4" />
                  Cerrar sesión
                </Button>
              ) : (
                <Button variant="outline" size="sm" className="w-full h-9" asChild>
                  <Link href="/auth/login">Iniciar sesión</Link>
                </Button>
              )}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
