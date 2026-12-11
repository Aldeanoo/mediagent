"use client";

import * as React from "react";
import { usePathname, useRouter } from "next/navigation";
import type { Business, BusinessBundle, Job, Notification } from "@mos/schemas";
import { api, ApiClientError } from "@/lib/api";
import { isMockMode } from "@/lib/env";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { useLiveUpdates, type LiveConnectionMode } from "@/hooks/use-live-updates";

const ACTIVE_BUSINESS_KEY = "mos_active_business_id";

export interface WorkspaceContextValue {
  businesses: Business[];
  activeBusinessId: string | null;
  activeBundle: BusinessBundle | null;
  jobs: Job[];
  notifications: Notification[];
  unreadCount: number;
  loading: boolean;
  authChecked: boolean;
  authenticated: boolean;
  error: string | null;
  isMock: boolean;
  liveMode: LiveConnectionMode;
  userEmail: string | null;
  selectBusiness: (businessId: string) => void;
  refreshAll: () => Promise<void>;
  refreshLive: () => Promise<void>;
  markNotificationRead: (notificationId: string) => Promise<void>;
  signOut: () => Promise<void>;
}

const WorkspaceContext = React.createContext<WorkspaceContextValue | null>(null);

export function WorkspaceProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();

  const [businesses, setBusinesses] = React.useState<Business[]>([]);
  const [activeBusinessId, setActiveBusinessId] = React.useState<string | null>(null);
  const [activeBundle, setActiveBundle] = React.useState<BusinessBundle | null>(null);
  const [jobs, setJobs] = React.useState<Job[]>([]);
  const [notifications, setNotifications] = React.useState<Notification[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [authChecked, setAuthChecked] = React.useState(() => isMockMode());
  const [authenticated, setAuthenticated] = React.useState(() => isMockMode());
  const [error, setError] = React.useState<string | null>(null);
  const [userEmail, setUserEmail] = React.useState<string | null>(() =>
    isMockMode() ? "demo@fuocolento.example" : null
  );

  const mock = isMockMode();

  const clearWorkspaceData = React.useCallback(() => {
    setBusinesses([]);
    setActiveBusinessId(null);
    setActiveBundle(null);
    setJobs([]);
    setNotifications([]);
  }, []);

  const loadBusinessDetails = React.useCallback(async (businessId: string) => {
    const [bundle, jobList, notificationList] = await Promise.all([
      api.getBusiness(businessId),
      api.listJobs(businessId),
      api.listNotifications(businessId),
    ]);
    setActiveBundle(bundle);
    setJobs(jobList);
    setNotifications(notificationList);
  }, []);

  const refreshAll = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await api.listBusinesses();
      setBusinesses(list);

      let chosenId: string | null = null;
      if (typeof window !== "undefined") {
        const stored = window.localStorage.getItem(ACTIVE_BUSINESS_KEY);
        if (stored && list.some((b) => b.id === stored)) {
          chosenId = stored;
        }
      }
      if (!chosenId) {
        chosenId = list[0]?.id ?? null;
      }

      setActiveBusinessId(chosenId);
      if (chosenId) {
        await loadBusinessDetails(chosenId);
      } else {
        setActiveBundle(null);
        setJobs([]);
        setNotifications([]);
      }
    } catch (err) {
      if (err instanceof ApiClientError) {
        if (err.isUnauthorized && !mock) {
          setAuthenticated(false);
          clearWorkspaceData();
          const next = pathname && pathname.startsWith("/app") ? `?next=${encodeURIComponent(pathname)}` : "";
          router.replace(`/auth/login${next}`);
          return;
        }
        setError(err.message);
      } else if (err instanceof Error) {
        setError(err.message);
      } else {
        setError("Error inesperado al cargar los negocios.");
      }
    } finally {
      setLoading(false);
    }
  }, [clearWorkspaceData, loadBusinessDetails, mock, pathname, router]);

  React.useEffect(() => {
    if (mock) {
      setAuthChecked(true);
      setAuthenticated(true);
      setUserEmail("demo@fuocolento.example");
      return;
    }

    const client = getSupabaseBrowserClient();
    if (!client) {
      setAuthChecked(true);
      setAuthenticated(false);
      setLoading(false);
      setError(
        "Supabase Auth no está configurado (faltan NEXT_PUBLIC_SUPABASE_URL y NEXT_PUBLIC_SUPABASE_ANON_KEY)."
      );
      return;
    }

    let mounted = true;

    void client.auth.getSession().then(({ data, error: sessionErr }) => {
      if (!mounted) return;
      if (sessionErr) {
        setError("No se pudo comprobar tu sesión de Supabase Auth.");
        setAuthenticated(false);
        setAuthChecked(true);
        setLoading(false);
        return;
      }
      const session = data.session;
      const isSignedIn = Boolean(session?.access_token);
      setAuthenticated(isSignedIn);
      setUserEmail(session?.user?.email ?? null);
      setAuthChecked(true);
      if (!isSignedIn) {
        clearWorkspaceData();
        setLoading(false);
      }
    });

    const { data: sub } = client.auth.onAuthStateChange((_evt, session) => {
      if (!mounted) return;
      const isSignedIn = Boolean(session?.access_token);
      setAuthenticated(isSignedIn);
      setUserEmail(session?.user?.email ?? null);
      setAuthChecked(true);
      if (!isSignedIn) {
        clearWorkspaceData();
        setLoading(false);
      }
    });

    return () => {
      mounted = false;
      sub.subscription.unsubscribe();
    };
  }, [clearWorkspaceData, mock]);

  React.useEffect(() => {
    if (!authChecked) return;
    if (!authenticated && !mock) {
      const next = pathname && pathname.startsWith("/app") ? `?next=${encodeURIComponent(pathname)}` : "";
      router.replace(`/auth/login${next}`);
      return;
    }
    void refreshAll();
  }, [authChecked, authenticated, mock, pathname, refreshAll, router]);

  const refreshLive = React.useCallback(async () => {
    if (!activeBusinessId || (!authenticated && !mock)) return;
    try {
      const [jobList, notificationList] = await Promise.all([
        api.listJobs(activeBusinessId),
        api.listNotifications(activeBusinessId),
      ]);
      setJobs(jobList);
      setNotifications(notificationList);
    } catch {
      // Keep previous live data visible during transient polling errors.
    }
  }, [activeBusinessId, authenticated, mock]);

  const selectBusiness = React.useCallback(
    (businessId: string) => {
      setActiveBusinessId(businessId);
      if (typeof window !== "undefined") {
        window.localStorage.setItem(ACTIVE_BUSINESS_KEY, businessId);
      }
      setLoading(true);
      setError(null);
      void loadBusinessDetails(businessId)
        .catch((err) => {
          setError(err instanceof Error ? err.message : "No se pudo cargar el negocio.");
        })
        .finally(() => setLoading(false));
    },
    [loadBusinessDetails]
  );

  const liveMode = useLiveUpdates(
    authenticated || mock ? activeBusinessId : null,
    () => {
      void refreshLive();
    }
  );

  const markNotificationRead = React.useCallback(async (notificationId: string) => {
    setNotifications((prev) =>
      prev.map((n) => (n.id === notificationId ? { ...n, read: true } : n))
    );
    try {
      const updated = await api.markNotificationRead(notificationId);
      setNotifications((prev) =>
        prev.map((n) => (n.id === updated.id ? updated : n))
      );
    } catch {
      setNotifications((prev) =>
        prev.map((n) => (n.id === notificationId ? { ...n, read: false } : n))
      );
    }
  }, []);

  const signOut = React.useCallback(async () => {
    const client = getSupabaseBrowserClient();
    if (client) {
      await client.auth.signOut();
    }
    if (typeof window !== "undefined") {
      window.localStorage.removeItem(ACTIVE_BUSINESS_KEY);
    }
    setUserEmail(null);
    setAuthenticated(false);
    clearWorkspaceData();
  }, [clearWorkspaceData]);

  const unreadCount = React.useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications]
  );

  return (
    <WorkspaceContext.Provider
      value={{
        businesses,
        activeBusinessId,
        activeBundle,
        jobs,
        notifications,
        unreadCount,
        loading,
        authChecked,
        authenticated,
        error,
        isMock: mock,
        liveMode,
        userEmail,
        selectBusiness,
        refreshAll,
        refreshLive,
        markNotificationRead,
        signOut,
      }}
    >
      {children}
    </WorkspaceContext.Provider>
  );
}

export function useWorkspace(): WorkspaceContextValue {
  const ctx = React.useContext(WorkspaceContext);
  if (!ctx) {
    throw new Error("useWorkspace debe usarse dentro de WorkspaceProvider.");
  }
  return ctx;
}
