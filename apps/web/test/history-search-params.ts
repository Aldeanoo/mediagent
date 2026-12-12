import { useMemo, useSyncExternalStore } from "react";

// Test double for `next/navigation`'s useSearchParams. In the app, Next syncs
// useSearchParams with native history.pushState/replaceState and with popstate;
// jsdom has no router, so this module mirrors that contract for components under test.
const listeners = new Set<() => void>();

function notify() {
  for (const listener of listeners) listener();
}

for (const method of ["pushState", "replaceState"] as const) {
  const native = window.history[method].bind(window.history);
  window.history[method] = (...args: Parameters<History["pushState"]>) => {
    native(...args);
    notify();
  };
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  window.addEventListener("popstate", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("popstate", listener);
  };
}

export function useSearchParams() {
  const search = useSyncExternalStore(subscribe, () => window.location.search, () => "");
  return useMemo(() => new URLSearchParams(search), [search]);
}
