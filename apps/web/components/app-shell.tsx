"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  BarChart3,
  Bell,
  BookMarked,
  CalendarDays,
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
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { resetMockState } from "@/lib/mock-store";
import { cn, formatDateShort } from "@/lib/utils";

interface NavItem {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  soon?: boolean;
}

const NAV_ITEMS: NavItem[] = [
  { href: "/app", label: "Panel", icon: LayoutDashboard },
  { href: "/app/studio", label: "Content Studio", icon: Clapperboard },
  { href: "/app/rules", label: "Reglas del negocio", icon: BookMarked },
  { href: "/app/chat", label: "Chat", icon: MessageSquareText },
  { href: "/app/calendar", label: "Calendario", icon: CalendarDays },
  { href: "/app/website", label: "Website Studio", icon: Globe },
  { href: "/app/analytics", label: "Analíticas", icon: BarChart3, soon: true },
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
    if (notifOpen) {
      document.addEventListener("mousedown", handleOutside);
      return () => document.removeEventListener("mousedown", handleOutside);
    }
  }, [notifOpen]);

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
        <p className="text-sm text-ink-muted">Comprobando sesión...</p>
      </div>
    );
  }

  return (
    <div className="min-h-dvh flex flex-col bg-canvas text-ink">
      {isMock ? (
        <div
          role="status"
          className="border-b border-[#e5c1b9] bg-accent-soft px-4 py-2 text-xs text-ink"
        >
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="accent" className="bg-panel">
                Datos de demostración
              </Badge>
              <span className="text-ink-muted">
                Modo local de prueba activado (<code className="font-mono">NEXT_PUBLIC_API_MOCK=1</code>). Los cambios se guardan solo en tu navegador.
              </span>
            </div>
            <button
              type="button"
              onClick={handleResetDemo}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#d9afa6] bg-panel px-2.5 py-1 text-xs font-medium text-ink hover:bg-muted cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Restaurar demo
            </button>
          </div>
        </div>
      ) : null}

      <div className="flex flex-1 min-w-0">
        {/* Desktop Sidebar */}
        <aside className="hidden lg:flex lg:w-64 lg:shrink-0 lg:flex-col border-r border-border bg-muted/45">
          <div className="flex h-16 items-center justify-between px-5 border-b border-border">
            <Link
              href="/app"
              className="flex items-center gap-2.5 font-display text-lg font-semibold text-ink"
            >
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-accent text-sm font-bold text-white">
                M
              </span>
              <span>Marketing OS</span>
            </Link>
          </div>

          <div className="p-4 border-b border-border space-y-2.5">
            <label htmlFor="desktop-biz-select" className="block text-xs font-medium text-ink-muted">
              Negocio activo
            </label>
            <div className="flex items-center gap-2">
              <select
                id="desktop-biz-select"
                value={activeBusinessId ?? ""}
                onChange={(e) => selectBusiness(e.target.value)}
                disabled={businesses.length === 0}
                className="h-9 w-full min-w-0 rounded-lg border border-border bg-panel px-2.5 text-sm font-medium text-ink focus:border-accent"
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
            </div>
            <div className="flex items-center justify-between gap-2">
              {activeBusiness?.isExample ? (
                <Badge variant="warn">Ejemplo</Badge>
              ) : (
                <span className="text-xs text-ink-subtle font-mono truncate">
                  {activeBusiness?.slug ?? "—"}
                </span>
              )}
              <Link
                href="/onboarding"
                className="inline-flex items-center gap-1 text-xs font-medium text-accent hover:text-accent-hover"
              >
                <Plus className="h-3.5 w-3.5" />
                Nuevo negocio
              </Link>
            </div>
          </div>

          <nav aria-label="Navegación principal" className="flex-1 p-3 space-y-1">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = isActiveNav(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                    active
                      ? "bg-panel text-ink shadow-xs border border-border"
                      : "text-ink-muted hover:bg-panel/70 hover:text-ink"
                  )}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <Icon
                      className={cn(
                        "h-4 w-4 shrink-0",
                        active ? "text-accent" : "text-ink-subtle"
                      )}
                    />
                    <span className="truncate">{item.label}</span>
                  </span>
                  {item.soon ? (
                    <span className="text-[11px] text-ink-subtle">Pronto</span>
                  ) : null}
                </Link>
              );
            })}
          </nav>

          <div className="p-4 border-t border-border space-y-3 text-xs">
            <div className="flex items-center justify-between text-ink-muted">
              <span>Estado de sincronía</span>
              <span className="font-medium text-ink">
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
                  className="inline-flex items-center gap-1 text-ink-muted hover:text-ink cursor-pointer"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  Salir
                </button>
              </div>
            ) : (
              <Link
                href="/auth/login"
                className="block text-center rounded-lg border border-border bg-panel py-1.5 font-medium text-ink hover:bg-muted"
              >
                Iniciar sesión
              </Link>
            )}
          </div>
        </aside>

        {/* Main column */}
        <div className="flex flex-1 flex-col min-w-0">
          {/* Top bar */}
          <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-3 border-b border-border bg-canvas/95 px-4 sm:px-6 backdrop-blur-xs">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                aria-label="Abrir menú de navegación"
                onClick={() => setMobileMenuOpen(true)}
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-border bg-panel text-ink lg:hidden cursor-pointer"
              >
                <Menu className="h-5 w-5" />
              </button>

              <div className="flex items-center gap-2 min-w-0 lg:hidden">
                <select
                  aria-label="Seleccionar negocio"
                  value={activeBusinessId ?? ""}
                  onChange={(e) => selectBusiness(e.target.value)}
                  disabled={businesses.length === 0}
                  className="h-9 max-w-[190px] sm:max-w-[260px] truncate rounded-lg border border-border bg-panel px-2.5 text-sm font-medium text-ink"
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
                {activeBusiness?.isExample ? <Badge variant="warn">Ejemplo</Badge> : null}
              </div>

              <div className="hidden lg:flex items-center gap-2.5 min-w-0">
                <span className="font-display text-base font-semibold text-ink truncate">
                  {activeBusiness?.name ?? "Tu espacio de marketing"}
                </span>
                {activeBusiness?.isExample ? <Badge variant="warn">Ejemplo</Badge> : null}
                {activeBusiness?.languages ? (
                  <span className="text-xs text-ink-muted">
                    Contenido en{" "}
                    <span className="font-medium uppercase text-ink">
                      {activeBusiness.languages.content}
                    </span>
                  </span>
                ) : null}
              </div>
            </div>

            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" asChild className="hidden sm:inline-flex">
                <Link href="/onboarding">
                  <Plus className="h-4 w-4" />
                  Nuevo negocio
                </Link>
              </Button>

              {/* Notification Bell */}
              <div className="relative" ref={notifRef}>
                <button
                  type="button"
                  aria-label="Notificaciones"
                  aria-expanded={notifOpen}
                  onClick={() => setNotifOpen((prev) => !prev)}
                  className="relative inline-flex h-9 w-9 items-center justify-center rounded-lg border border-border bg-panel text-ink hover:bg-muted cursor-pointer"
                >
                  <Bell className="h-4 w-4" />
                  {unreadCount > 0 ? (
                    <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-accent px-1 text-[10px] font-semibold text-white">
                      {unreadCount}
                    </span>
                  ) : null}
                </button>

                {notifOpen ? (
                  <div
                    role="dialog"
                    aria-label="Notificaciones recientes"
                    className="absolute right-0 mt-2 w-[320px] sm:w-[360px] rounded-xl border border-border bg-panel shadow-lg overflow-hidden z-40"
                  >
                    <div className="flex items-center justify-between border-b border-border px-4 py-3">
                      <span className="font-display text-sm font-semibold text-ink">
                        Avisos del estudio
                      </span>
                      <span className="text-xs text-ink-muted">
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
                            <span className="mt-1.5 block text-[11px] text-ink-subtle">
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
                <div role="alert" className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg bg-error-soft p-3 text-sm text-error">
                  <p>{error}</p>
                  <Button variant="outline" size="sm" onClick={() => void refreshAll()}>Reintentar</Button>
                </div>
              ) : null}
              {loading && activeBusinessId && !activeBundle ? <p role="status">Cargando el negocio…</p> : children}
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
          <div className="relative z-10 flex w-72 max-w-[85vw] flex-col bg-canvas border-r border-border shadow-xl">
            <div className="flex h-16 items-center justify-between px-4 border-b border-border">
              <Link
                href="/app"
                className="flex items-center gap-2 font-display text-lg font-semibold text-ink"
              >
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-accent text-sm font-bold text-white">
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
            <nav aria-label="Menú móvil" className="flex-1 overflow-y-auto p-3 space-y-1">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = isActiveNav(item.href);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={cn(
                      "flex items-center justify-between gap-2 rounded-lg px-3 py-2.5 text-sm font-medium",
                      active
                        ? "bg-panel text-ink border border-border"
                        : "text-ink-muted hover:bg-muted"
                    )}
                  >
                    <span className="flex items-center gap-2.5">
                      <Icon className={cn("h-4 w-4", active ? "text-accent" : "text-ink-subtle")} />
                      {item.label}
                    </span>
                    {item.soon ? (
                      <span className="text-[11px] text-ink-subtle">Pronto</span>
                    ) : null}
                  </Link>
                );
              })}
            </nav>
            <div className="border-t border-border p-4 space-y-2">
              <Button variant="primary" className="w-full" asChild>
                <Link href="/onboarding">
                  <Plus className="h-4 w-4" />
                  Nuevo negocio
                </Link>
              </Button>
              {userEmail ? (
                <Button variant="outline" className="w-full" onClick={handleSignOut}>
                  <LogOut className="h-4 w-4" />
                  Cerrar sesión
                </Button>
              ) : (
                <Button variant="outline" className="w-full" asChild>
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
