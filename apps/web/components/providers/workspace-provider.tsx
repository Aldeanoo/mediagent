"use client";

import * as React from "react";
import type { Business, BusinessBundle, Job, Notification } from "@mos/schemas";
import { api, ApiClientError } from "@/lib/api";
import { isMockMode } from "@/lib/env";
import { mockStore } from "@/lib/mock-store";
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
  error: string | null;
  isMock: boolean;
  liveMode: LiveConnectionMode;
  userEmail: string | null;
  selectBusiness: (businessId: string) => void;
  refreshAll: () => Promise<void>;
  refreshLive: () => Promise<void>;
  markNotificationRead: (notificationId: string) => void;
  signOut: () => Promise<void>;
}

const WorkspaceContext = React.createContext<WorkspaceContextValue | null>(null);

export function WorkspaceProvider({ children }: { children: React.ReactNode }) {
  const [businesses, setBusinesses] = React.useState<Business[]>([]);
  const [activeBusinessId, setActiveBusinessId] = React.useState<string | null>(null);
  const [activeBundle, setActiveBundle] = React.useState<BusinessBundle | null>(null);
  const [jobs, setJobs] = React.useState<Job[]>([]);
  const [notifications, setNotifications] = React.useState<Notification[]>([]);
  const [localReadIds, setLocalReadIds] = React.useState<Set<string>>(() => new Set());
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [userEmail, setUserEmail] = React.useState<string | null>(null);

  const mock = isMockMode();

  React.useEffect(() => {
    const client = getSupabaseBrowserClient();
    if (!client) {
      if (mock) setUserEmail("demo@fuocolento.example");
      return;
    }
    let mounted = true;
    void client.auth.getUser().then(({ data }) => {
      if (mounted) {
        setUserEmail(data.user?.email ?? (mock ? "demo@fuocolento.example" : null));
      }
    });
    const { data: sub } = client.auth.onAuthStateChange((_evt, session) => {
      setUserEmail(session?.user?.email ?? (mock ? "demo@fuocolento.example" : null));
    });
    return () => {
      mounted = false;
      sub.subscription.unsubscribe();
    };
  }, [mock]);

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
        setError(err.message);
      } else if (err instanceof Error) {
        setError(err.message);
      } else {
        setError("Error inesperado al cargar los negocios.");
      }
    } finally {
      setLoading(false);
    }
  }, [loadBusinessDetails]);

  const refreshLive = React.useCallback(async () => {
    if (!activeBusinessId) return;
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
  }, [activeBusinessId]);

  React.useEffect(() => {
    void refreshAll();
  }, [refreshAll]);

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

  const liveMode = useLiveUpdates(activeBusinessId, () => {
    void refreshLive();
  });

  const markNotificationRead = React.useCallback(
    (notificationId: string) => {
      setLocalReadIds((prev) => new Set(prev).add(notificationId));
      if (mock) {
        mockStore.markNotificationRead(notificationId);
      }
      setNotifications((prev) =>
        prev.map((n) => (n.id === notificationId ? { ...n, read: true } : n))
      );
    },
    [mock]
  );

  const signOut = React.useCallback(async () => {
    const client = getSupabaseBrowserClient();
    if (client) {
      await client.auth.signOut();
    }
    setUserEmail(null);
  }, []);

  const mergedNotifications = React.useMemo(
    () =>
      notifications.map((n) =>
        localReadIds.has(n.id) ? { ...n, read: true } : n
      ),
    [notifications, localReadIds]
  );

  const unreadCount = React.useMemo(
    () => mergedNotifications.filter((n) => !n.read).length,
    [mergedNotifications]
  );

  return (
    <WorkspaceContext.Provider
      value={{
        businesses,
        activeBusinessId,
        activeBundle,
        jobs,
        notifications: mergedNotifications,
        unreadCount,
        loading,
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
