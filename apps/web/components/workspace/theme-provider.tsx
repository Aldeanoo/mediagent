"use client";

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { DEFAULT_THEME, normalizeTheme, paintWorkspaceTheme, readWorkspaceTheme, THEME_KEY, type WorkspaceTheme } from "@/lib/workspace-theme";

type ThemeContextValue = {
  theme: WorkspaceTheme;
  updateTheme: (theme: WorkspaceTheme) => void;
};

const ThemeContext = createContext<ThemeContextValue>({
  theme: DEFAULT_THEME,
  updateTheme: () => undefined,
});

export const useWorkspaceTheme = () => useContext(ThemeContext);

export function WorkspaceThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState(DEFAULT_THEME);
  const currentTheme = useRef(DEFAULT_THEME);
  const account = useRef<string | null>(null);
  const pendingWrite = useRef<ReturnType<typeof setTimeout> | null>(null);
  const writes = useRef(Promise.resolve());

  function apply(next: WorkspaceTheme) {
    currentTheme.current = next;
    paintWorkspaceTheme(next);
    setTheme(next);
    try {
      localStorage.setItem(THEME_KEY, JSON.stringify(next));
    } catch {
      // The active page still reflects the theme when storage is disabled.
    }
  }

  useEffect(() => {
    apply(readWorkspaceTheme());
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const updateSystem = () => paintWorkspaceTheme(currentTheme.current);
    const updateStorage = (event: StorageEvent) => {
      if (event.key === THEME_KEY || event.key === null) apply(readWorkspaceTheme());
    };
    media.addEventListener("change", updateSystem);
    window.addEventListener("storage", updateStorage);
    const client = getSupabaseBrowserClient();
    const subscription = client?.auth.onAuthStateChange((_event, session) => {
      const user = session?.user;
      const previous = account.current;
      account.current = user?.id ?? null;
      if (user && user.id !== previous && user.user_metadata?.workspace_theme_v1) {
        apply(normalizeTheme(user.user_metadata.workspace_theme_v1));
      }
    });
    return () => {
      subscription?.data.subscription.unsubscribe();
      media.removeEventListener("change", updateSystem);
      window.removeEventListener("storage", updateStorage);
    };
  }, []);

  function updateTheme(next: WorkspaceTheme) {
    apply(next);
    if (pendingWrite.current) clearTimeout(pendingWrite.current);
    const userId = account.current;
    if (!userId) return;
    pendingWrite.current = setTimeout(() => {
      writes.current = writes.current.then(async () => {
        if (account.current !== userId) return;
        const client = getSupabaseBrowserClient();
        const response = await client?.auth.updateUser({ data: { workspace_theme_v1: next } });
        if (response?.error) throw response.error;
      }).catch(() => {
        toast.error("La apariencia se guardó en este navegador. No se pudo sincronizar con tu cuenta.");
      });
    }, 350);
  }

  return <ThemeContext.Provider value={{ theme, updateTheme }}>{children}</ThemeContext.Provider>;
}

