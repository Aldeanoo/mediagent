"use client";

import * as React from "react";
import type { LucideIcon } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { cn } from "@/lib/utils";

/**
 * Second-level navigation inside a workspace page: a horizontal bar of sub-views
 * whose active view lives in the URL as `?tab=<id>`.
 *
 * Each page owns one constant list of tabs; the first tab is the default view.
 * `usePageTabs` reads the active tab from the URL and changes it with
 * `history.pushState`, which Next syncs into `useSearchParams`, so reload,
 * back/forward and direct links all land on the same view.
 */

export interface PageTab<Id extends string = string> {
  readonly id: Id;
  readonly label: string;
  readonly icon: LucideIcon;
}

/** A page always has a default view, so its tab list is never empty. */
export type PageTabList<Id extends string> = readonly [PageTab<Id>, ...PageTab<Id>[]];

export const PAGE_TAB_PARAM = "tab";

/**
 * Scroll margin for anything scrolled into view on a page with this bar (a sub-view,
 * an `id` anchor): clears the workspace top bar (h-14) plus this sticky bar (h-12).
 */
export const PAGE_SUBNAV_SCROLL_MARGIN = "scroll-mt-30";

export interface PageTabs<Id extends string> {
  readonly tabs: PageTabList<Id>;
  readonly active: Id;
  /** Pushes a history entry with `?tab=<id>`, keeping the other query params. */
  readonly select: (id: Id) => void;
  /** Relative link to a tab that keeps the other query params. */
  readonly hrefFor: (id: Id) => string;
  /** Attached to the active sub-view; it takes focus when the tab changes. */
  readonly panelRef: React.RefObject<HTMLElement | null>;
}

/** The requested tab when it belongs to the page, otherwise the page's default tab. */
export function resolvePageTab<Id extends string>(tabs: PageTabList<Id>, requested: string | null): Id {
  return tabs.find((tab) => tab.id === requested)?.id ?? tabs[0].id;
}

export function usePageTabs<Id extends string>(tabs: PageTabList<Id>): PageTabs<Id> {
  const searchParams = useSearchParams();
  const active = resolvePageTab(tabs, searchParams.get(PAGE_TAB_PARAM));
  const panelRef = React.useRef<HTMLElement | null>(null);
  const shown = React.useRef(active);

  // Move focus to the new view after a tab change (click, link, back/forward),
  // never on the first render, and bring its top back under the sticky bars.
  React.useEffect(() => {
    if (shown.current === active) return;
    shown.current = active;
    const panel = panelRef.current;
    if (!panel) return;
    panel.focus({ preventScroll: true });
    const clearance = Number.parseFloat(getComputedStyle(panel).scrollMarginTop) || 0;
    if (panel.getBoundingClientRect().top < clearance) panel.scrollIntoView({ block: "start" });
  }, [active]);

  const select = (id: Id) => {
    if (id === active) return;
    const url = new URL(window.location.href);
    url.searchParams.set(PAGE_TAB_PARAM, id);
    // Same URL as `hrefFor`: a hash names an anchor in the view being left.
    url.hash = "";
    window.history.pushState(null, "", url);
  };

  const hrefFor = (id: Id) => {
    const params = new URLSearchParams(searchParams.toString());
    params.set(PAGE_TAB_PARAM, id);
    return `?${params.toString()}`;
  };

  return { tabs, active, select, hrefFor, panelRef };
}

function isPlainLeftClick(event: React.MouseEvent) {
  return event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
}

/**
 * Link to one of the page's sub-views. A plain click switches in place; a
 * modified click (new tab, new window) follows the real `?tab=` href.
 */
export function PageTabLink<Id extends string>({
  nav,
  id,
  onClick,
  ...props
}: Omit<React.ComponentProps<"a">, "href"> & { nav: PageTabs<Id>; id: Id }) {
  return (
    <a
      {...props}
      href={nav.hrefFor(id)}
      onClick={(event) => {
        onClick?.(event);
        if (event.defaultPrevented || !isPlainLeftClick(event)) return;
        event.preventDefault();
        nav.select(id);
      }}
    />
  );
}

type Overflow = "none" | "start" | "end" | "both";

function readOverflow(scroller: HTMLElement): Overflow {
  const hiddenStart = scroller.scrollLeft > 1;
  const hiddenEnd = scroller.scrollLeft + scroller.clientWidth < scroller.scrollWidth - 1;
  if (hiddenStart && hiddenEnd) return "both";
  if (hiddenStart) return "start";
  return hiddenEnd ? "end" : "none";
}

/** Fades the cut edges while more tabs wait off-screen (see the data-[overflow] classes). */
function syncOverflow(scroller: HTMLElement) {
  scroller.dataset.overflow = readOverflow(scroller);
}

/** Centres the current tab when the bar scrolls sideways. */
function revealCurrent(scroller: HTMLElement) {
  const current = scroller.querySelector<HTMLElement>('[aria-current="page"]');
  if (current && scroller.scrollWidth > scroller.clientWidth) {
    scroller.scrollLeft = Math.max(0, current.offsetLeft - (scroller.clientWidth - current.offsetWidth) / 2);
  }
  syncOverflow(scroller);
}

export function PageSubnav<Id extends string>({
  nav,
  label,
  counts,
  badges,
  leading,
  className,
}: {
  nav: PageTabs<Id>;
  /** Accessible name of the navigation landmark, e.g. "Secciones del panel". */
  label: string;
  counts?: Partial<Record<Id, number | string>>;
  /** Extra decoration after a tab's label (status dots); must be aria-hidden. */
  badges?: Partial<Record<Id, React.ReactNode>>;
  /** Content before the tabs, such as a way back to the parent page. */
  leading?: React.ReactNode;
  className?: string;
}) {
  const scrollerRef = React.useRef<HTMLElement>(null);
  // Long tab sets drop their icons until the screen is wide enough to show them all.
  const dense = nav.tabs.length > 6;

  // Keep the active tab in view: on every tab change, and whenever the bar or its
  // tabs change size (narrower window, web fonts arriving, counts appearing).
  React.useLayoutEffect(() => {
    if (scrollerRef.current) revealCurrent(scrollerRef.current);
  }, [nav.active]);

  React.useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    const onScroll = () => syncOverflow(scroller);
    const onResize = () => revealCurrent(scroller);
    scroller.addEventListener("scroll", onScroll, { passive: true });
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(onResize);
    observer?.observe(scroller);
    if (scroller.firstElementChild) observer?.observe(scroller.firstElementChild);
    window.addEventListener("resize", onResize);
    return () => {
      scroller.removeEventListener("scroll", onScroll);
      observer?.disconnect();
      window.removeEventListener("resize", onResize);
    };
  }, []);

  return (
    <div
      data-slot="page-subnav"
      className={cn(
        "sticky top-14 z-10 flex h-12 min-w-0 items-center gap-3 border-b border-border bg-background/95 backdrop-blur-xs",
        className,
      )}
    >
      {leading ? (
        <>
          <div className="flex shrink-0 items-center">{leading}</div>
          <span aria-hidden="true" className="h-4 w-px shrink-0 bg-border" />
        </>
      ) : null}
      <nav
        ref={scrollerRef}
        aria-label={label}
        data-overflow="none"
        className={cn(
          "relative -mx-1 flex min-w-0 flex-1 items-center self-stretch overflow-x-auto overscroll-x-contain px-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
          "data-[overflow=end]:[mask-image:linear-gradient(to_right,#000_calc(100%-2.5rem),transparent)]",
          "data-[overflow=start]:[mask-image:linear-gradient(to_left,#000_calc(100%-2.5rem),transparent)]",
          "data-[overflow=both]:[mask-image:linear-gradient(to_right,transparent,#000_2.5rem,#000_calc(100%-2.5rem),transparent)]",
        )}
      >
        <ul className="flex items-center gap-0.5">
          {nav.tabs.map(({ id, label: tabLabel, icon: Icon }) => {
            const current = id === nav.active;
            const count = counts?.[id];
            const badge = badges?.[id];
            return (
              <li key={id} className="flex">
                <PageTabLink
                  nav={nav}
                  id={id}
                  aria-current={current ? "page" : undefined}
                  className={cn(
                    "group inline-flex h-8.5 shrink-0 items-center gap-2 rounded-md px-3 text-[13px] font-medium whitespace-nowrap text-muted-foreground outline-none",
                    "transition-[background-color,color] duration-150 ease-[var(--ease-out)] hover:bg-muted hover:text-foreground",
                    "focus-visible:ring-[3px] focus-visible:ring-ring/30",
                    "aria-[current=page]:bg-accent aria-[current=page]:text-foreground aria-[current=page]:inset-ring aria-[current=page]:inset-ring-border",
                    dense && "max-2xl:px-2.5",
                  )}
                >
                  <Icon
                    aria-hidden="true"
                    className={cn(
                      "size-4 shrink-0 transition-colors duration-150 group-aria-[current=page]:text-primary",
                      dense && "max-2xl:hidden",
                    )}
                  />
                  <span>{tabLabel}</span>
                  {count !== undefined ? (
                    // The space keeps label and count apart in the link's accessible name.
                    <>
                      {" "}
                      <span className="inline-flex h-4.5 min-w-5 items-center justify-center rounded-full bg-muted px-1.5 font-mono text-[11px] leading-none font-medium tabular-nums text-muted-foreground group-aria-[current=page]:bg-card group-aria-[current=page]:text-foreground">
                        {count}
                      </span>
                    </>
                  ) : null}
                  {badge}
                </PageTabLink>
              </li>
            );
          })}
        </ul>
      </nav>
    </div>
  );
}

/**
 * One sub-view of a page. Renders only while its tab is active, unless `forceMount`
 * keeps it mounted (hidden) to preserve its state between visits.
 */
export function PageSubview<Id extends string>({
  nav,
  id,
  forceMount = false,
  className,
  children,
}: {
  nav: PageTabs<Id>;
  id: Id;
  forceMount?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  const active = nav.active === id;
  if (!active && !forceMount) return null;
  const tab = nav.tabs.find((item) => item.id === id);
  if (!tab) throw new Error(`PageSubview "${id}" is not one of the page's tabs.`);
  return (
    <section
      ref={active ? nav.panelRef : undefined}
      tabIndex={-1}
      aria-label={tab.label}
      hidden={!active}
      className={cn("min-w-0 outline-none", PAGE_SUBNAV_SCROLL_MARGIN, className)}
    >
      {children}
    </section>
  );
}
