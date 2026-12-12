"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Maximize2, PanelRight, Pin, PinOff, Sparkles, X } from "lucide-react";
import {
  createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore,
  type KeyboardEvent, type PointerEvent, type ReactNode,
} from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const LazyAssistantChat = dynamic(() => import("./assistant-chat").then((module) => module.AssistantChat), {
  ssr: false,
  loading: () => <h2 tabIndex={-1} id="assistant-drawer-heading" className="p-5 font-semibold">Asistente del proyecto</h2>,
});
const wideQuery = "(min-width: 64rem)";
const desktopQuery = "(min-width: 48rem)";
const minWidth = 340;
const maxWidth = 640;

function subscribeDesktop(listener: () => void) {
  const desktop = matchMedia(desktopQuery);
  const wide = matchMedia(wideQuery);
  desktop.addEventListener("change", listener);
  wide.addEventListener("change", listener);
  return () => {
    desktop.removeEventListener("change", listener);
    wide.removeEventListener("change", listener);
  };
}

function clampWidth(value: number) {
  return Math.round(Math.min(maxWidth, Math.max(minWidth, value)));
}

function settings() {
  try {
    const saved: { pinned?: boolean; width?: number } = JSON.parse(localStorage.getItem("mos.assistant.drawer") ?? "{}");
    return { pinned: saved.pinned === true, width: typeof saved.width === "number" ? clampWidth(saved.width) : 440 };
  } catch {
    return { pinned: false, width: 440 };
  }
}

function persistSettings(value: { pinned: boolean; width: number }) {
  try {
    localStorage.setItem("mos.assistant.drawer", JSON.stringify(value));
  } catch {
    // The drawer remains resizable without local storage.
  }
}

const DrawerContext = createContext<{
  open: boolean;
  everOpened: boolean;
  docked: boolean;
  toggle: () => void;
  close: () => void;
  setDocked: (docked: boolean) => void;
} | null>(null);

export function useAssistantDocked(): boolean {
  return useContext(DrawerContext)?.docked ?? false;
}

export function AssistantDrawerProvider({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [everOpened, setEverOpened] = useState(false);
  const [docked, setDocked] = useState(false);
  const onChatPage = pathname === "/app/chat";
  const toggle = useCallback(() => {
    if (onChatPage) {
      document.querySelector<HTMLElement>("[data-assistant-composer]")?.focus();
      return;
    }
    setOpen((value) => !value);
    setEverOpened(true);
  }, [onChatPage]);
  const close = useCallback(() => setOpen(false), []);
  useEffect(() => {
    function shortcuts(event: globalThis.KeyboardEvent) {
      if (event.defaultPrevented || event.isComposing || event.repeat) return;
      if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "j") {
        event.preventDefault();
        toggle();
      }
    }
    window.addEventListener("keydown", shortcuts);
    return () => window.removeEventListener("keydown", shortcuts);
  }, [toggle]);
  return <DrawerContext.Provider value={{ open, everOpened, docked, toggle, close, setDocked }}>{children}</DrawerContext.Provider>;
}

export function AssistantTrigger() {
  const drawer = useContext(DrawerContext)!;
  const onChatPage = usePathname() === "/app/chat";
  return (
    <Button id="assistant-trigger" type="button" variant={drawer.open && !onChatPage ? "secondary" : "outline"}
      size="sm" onClick={drawer.toggle} aria-label="Asistente"
      aria-keyshortcuts="Control+J Meta+J" aria-expanded={onChatPage ? undefined : drawer.open}
      aria-haspopup={onChatPage ? undefined : "dialog"} aria-controls={onChatPage || !drawer.open ? undefined : "assistant-drawer"}
      title="Asistente del proyecto (Ctrl+J)" className="size-8 sm:h-8 sm:w-auto">
      <Sparkles aria-hidden="true" />
      <span className="hidden sm:inline">Asistente</span>
    </Button>
  );
}

export function AssistantDrawer() {
  const drawer = useContext(DrawerContext)!;
  const pathname = usePathname();
  const onChatPage = pathname === "/app/chat";
  const desktop = useSyncExternalStore(subscribeDesktop, () => matchMedia(desktopQuery).matches, () => false);
  const wide = useSyncExternalStore(subscribeDesktop, () => matchMedia(wideQuery).matches, () => false);
  const [layout, setLayout] = useState<{ pinned: boolean; width: number } | null>(null);
  const stored = layout ?? { pinned: false, width: 440 };
  const open = drawer.open && !onChatPage;
  const pinned = wide && stored.pinned;
  const docked = open && pinned;
  const { setDocked } = drawer;
  const dialog = useRef<HTMLDialogElement>(null);
  const pin = useRef<HTMLButtonElement>(null);
  const mode = useRef<boolean | undefined>(undefined);
  const wasOpen = useRef(false);
  const drag = useRef<{ startX: number; width: number } | null>(null);
  const resizeWidth = Math.min(stored.width, wide ? maxWidth : 580);

  useEffect(() => {
    setDocked(docked);
    return () => setDocked(false);
  }, [docked, setDocked]);

  useEffect(() => {
    if (drawer.everOpened && !layout) queueMicrotask(() => setLayout((current) => current ?? settings()));
  }, [drawer.everOpened, layout]);

  useLayoutEffect(() => {
    const node = dialog.current;
    if (!node) return;
    if (!open) {
      if (node.open) node.close();
      if (wasOpen.current && !onChatPage) document.getElementById("assistant-trigger")?.focus();
      wasOpen.current = false;
      return;
    }
    const changeMode = node.open && mode.current !== pinned;
    if (changeMode) node.close();
    if (!node.open) {
      if (pinned) node.show();
      else node.showModal();
      mode.current = pinned;
      if (changeMode) pin.current?.focus();
      else node.focus();
    }
    wasOpen.current = true;
  }, [open, pinned, onChatPage]);

  useEffect(() => {
    if (open && !pinned) {
      const previous = document.body.style.overflow;
      document.body.style.overflow = "hidden";
      return () => { document.body.style.overflow = previous; };
    }
  }, [open, pinned]);

  function updateWidth(width: number, save: boolean) {
    const next = { ...stored, width: clampWidth(Math.min(width, wide ? maxWidth : 580)) };
    setLayout(next);
    if (save) persistSettings(next);
  }

  function resizeByKey(event: KeyboardEvent<HTMLDivElement>) {
    const delta = event.key === "ArrowLeft" ? 24 : event.key === "ArrowRight" ? -24 : 0;
    if (!delta && event.key !== "Home" && event.key !== "End") return;
    event.preventDefault();
    updateWidth(event.key === "Home" ? minWidth : event.key === "End" ? maxWidth : resizeWidth + delta, true);
  }

  function startResize(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return;
    event.currentTarget.focus();
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { startX: event.clientX, width: resizeWidth };
  }

  function finishResize() {
    if (!drag.current) return;
    drag.current = null;
    persistSettings(stored);
  }

  if (!drawer.everOpened) return null;
  return (
    <div className={cn(pinned && open ? "relative shrink-0" : "contents")} style={pinned && open ? { width: resizeWidth } : undefined}>
      <dialog ref={dialog} id="assistant-drawer" tabIndex={-1} aria-labelledby="assistant-drawer-heading" aria-modal={!pinned}
        className={cn("m-0 h-dvh max-h-dvh min-w-0 max-w-none overflow-hidden bg-background p-0 text-foreground outline-none backdrop:bg-black/25",
          pinned ? "sticky top-0 w-full border-l" : "fixed inset-y-0 right-0 left-auto w-full md:border-l md:shadow-xl")}
        style={!pinned && desktop ? { width: resizeWidth } : undefined}
        onCancel={(event) => { event.preventDefault(); drawer.close(); }}
        onKeyDown={(event) => {
          if (pinned && event.key === "Escape") { event.preventDefault(); drawer.close(); }
        }}>
        {desktop ? <div role="separator" aria-label="Ancho del asistente" aria-orientation="vertical" aria-valuemin={minWidth}
          aria-valuemax={wide ? maxWidth : 580} aria-valuenow={resizeWidth} tabIndex={0}
          className="absolute inset-y-0 left-0 z-10 w-2 cursor-col-resize touch-none outline-none hover:bg-ring/25 focus-visible:bg-ring/40"
          onKeyDown={resizeByKey} onPointerDown={startResize} onPointerUp={finishResize} onLostPointerCapture={finishResize}
          onPointerMove={(event) => {
            if (drag.current) updateWidth(drag.current.width + drag.current.startX - event.clientX, false);
          }} /> : null}
        {!onChatPage ? <LazyAssistantChat variant="drawer" pathname={pathname} headingId="assistant-drawer-heading" actions={
          <div className="flex shrink-0 gap-0.5">
            <Button asChild size="icon-sm" variant="ghost" title="Abrir chat a pantalla completa">
              <Link href="/app/chat" aria-label="Abrir chat a pantalla completa" onClick={drawer.close}><Maximize2 aria-hidden="true" /></Link>
            </Button>
            {wide ? <Button ref={pin} type="button" size="icon-sm" variant="ghost" aria-pressed={pinned} aria-label={pinned ? "Desanclar asistente" : "Anclar asistente"}
              title={pinned ? "Desanclar asistente" : "Anclar asistente"} onClick={() => {
                const next = { ...stored, pinned: !pinned };
                setLayout(next);
                persistSettings(next);
              }}>{pinned ? <PinOff aria-hidden="true" /> : <Pin aria-hidden="true" />}</Button> : null}
            <Button type="button" size="icon-sm" variant="ghost" aria-label="Cerrar asistente" title="Cerrar asistente" onClick={drawer.close}>
              {pinned ? <PanelRight aria-hidden="true" /> : <X aria-hidden="true" />}
            </Button>
          </div>
        } /> : null}
      </dialog>
    </div>
  );
}
