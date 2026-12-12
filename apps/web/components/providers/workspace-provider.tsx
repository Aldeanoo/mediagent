"use client";

import * as React from "react";
import { usePathname, useRouter } from "next/navigation";
import type { Business, BusinessBundle, Job, Notification } from "@mos/schemas";
import { api, ApiClientError } from "@/lib/api";
import { isMockMode } from "@/lib/env";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { useLiveUpdates, type LiveConnectionMode } from "@/hooks/use-live-updates";

const ACTIVE_BUSINESS_KEY = "mos_active_business_id";

function readStoredBusiness() {
  try {
    return window.localStorage.getItem(ACTIVE_BUSINESS_KEY);
  } catch {
    return null;
  }
}

function storeBusiness(id: string | null) {
  try {
    if (id) window.localStorage.setItem(ACTIVE_BUSINESS_KEY, id);
    else window.localStorage.removeItem(ACTIVE_BUSINESS_KEY);
  } catch {
    // The active selection still works in memory.
  }
}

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
  userName: string | null;
  userProvider?: string | null;
  userCreatedAt?: string | null;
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
  const [userName, setUserName] = React.useState<string | null>(() =>
    isMockMode() ? "Cuenta demo" : null
  );
  const [userProvider, setUserProvider] = React.useState<string | null>(() =>
    isMockMode() ? "demo" : null
  );
  const [userCreatedAt, setUserCreatedAt] = React.useState<string | null>(() =>
    isMockMode() ? "2026-12-11T05:03:35.583Z" : null
  );

  const mock = isMockMode();

  const selected = React.useRef<string | null>(null);
  const selectionVersion = React.useRef(0);
  const detailRequest = React.useRef(0);
  const liveRequest = React.useRef(0);
  const listRequest = React.useRef(0);
  const userId = React.useRef<string | null>(null);
  const [sessionUserId, setSessionUserId] = React.useState<string | null>(null);

  const setSelection = React.useCallback((id: string | null) => {
    if (selected.current === id) return;
    selected.current = id;
    selectionVersion.current++;
    setActiveBusinessId(id);
    setActiveBundle(null);
    setJobs([]);
    setNotifications([]);
  }, []);

  const clearWorkspaceData = React.useCallback(() => {
    listRequest.current++;
    setSelection(null);
    setBusinesses([]);
    setLoading(false);
    setError(null);
  }, [setSelection]);

  const reportLoadError = React.useCallback((err: unknown) => {
    if (err instanceof ApiClientError && err.isUnauthorized && !mock) {
      clearWorkspaceData();
      setAuthenticated(false);
    } else {
      setError(err instanceof Error ? err.message : "No se pudo cargar el espacio de trabajo.");
    }
  }, [clearWorkspaceData, mock]);

  const refreshLive = React.useCallback(async () => {
    const businessId = selected.current;
    if (!businessId) return;
    const selection = selectionVersion.current;
    const request = ++liveRequest.current;
    try {
      const [jobList, notificationList] = await Promise.all([
        api.listJobs(businessId),
        api.listNotifications(businessId),
      ]);
      if (selection !== selectionVersion.current || request !== liveRequest.current) return;
      setJobs(jobList.filter((job) => job.businessId === businessId));
      setNotifications(notificationList.filter((notification) => notification.businessId === businessId));
    } catch (err) {
      if (selection === selectionVersion.current && request === liveRequest.current &&
          err instanceof ApiClientError && err.isUnauthorized) reportLoadError(err);
    }
  }, [reportLoadError]);

  const loadBusinessDetails = React.useCallback(async (businessId: string) => {
    const selection = selectionVersion.current;
    const request = ++detailRequest.current;
    const isCurrent = () => selection === selectionVersion.current && request === detailRequest.current;
    void refreshLive();
    try {
      const bundle = await api.getBusiness(businessId);
      if (!isCurrent()) return;
      if (bundle.business.id !== businessId || bundle.brand.businessId !== businessId ||
          bundle.preferences.businessId !== businessId) {
        throw new Error("La API devolvió datos de otro negocio.");
      }
      setActiveBundle(bundle);
    } catch (err) {
      if (isCurrent()) reportLoadError(err);
    } finally {
      if (isCurrent()) setLoading(false);
    }
  }, [refreshLive, reportLoadError]);

  const refreshAll = React.useCallback(async () => {
    const request = ++listRequest.current;
    const selection = selectionVersion.current;
    const isCurrent = () => request === listRequest.current && selection === selectionVersion.current;
    setError(null);
    try {
      const list = await api.listBusinesses();
      if (!isCurrent()) return;
      setBusinesses(list);
      const preferred = selected.current ?? readStoredBusiness();
      const chosenId = list.find((business) => business.id === preferred)?.id ?? list[0]?.id ?? null;
      setSelection(chosenId);
      if (chosenId) await loadBusinessDetails(chosenId);
      else setLoading(false);
    } catch (err) {
      if (isCurrent()) {
        reportLoadError(err);
        setLoading(false);
      }
    }
  }, [loadBusinessDetails, reportLoadError, setSelection]);

  React.useEffect(() => {
    if (mock) {
      setAuthChecked(true);
      setAuthenticated(true);
      setUserEmail("demo@fuocolento.example");
      setUserName("Cuenta demo");
      setUserProvider("demo");
      setUserCreatedAt("2026-12-11T05:03:35.583Z");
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

    const { data: sub } = client.auth.onAuthStateChange((_evt, session) => {
      if (!mounted) return;
      const nextUserId = session?.user.id ?? null;
      if (userId.current !== nextUserId) {
        clearWorkspaceData();
        userId.current = nextUserId;
        setSessionUserId(nextUserId);
        setLoading(Boolean(nextUserId));
      }
      const isSignedIn = Boolean(session?.access_token);
      setAuthenticated(isSignedIn);
      const email = session?.user?.email ?? null;
      const metaName =
        typeof session?.user?.user_metadata?.full_name === "string"
          ? session.user.user_metadata.full_name.trim()
          : typeof session?.user?.user_metadata?.name === "string"
            ? session.user.user_metadata.name.trim()
            : "";
      setUserEmail(email);
      setUserName(metaName || (email ? email.split("@")[0] ?? null : null));
      const rawProvider =
        typeof session?.user?.app_metadata?.provider === "string"
          ? session.user.app_metadata.provider
          : typeof session?.user?.identities?.[0]?.provider === "string"
            ? session.user.identities[0].provider
            : null;
      setUserProvider(rawProvider);
      setUserCreatedAt(typeof session?.user?.created_at === "string" ? session.user.created_at : null);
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
    if (!authChecked || authenticated || mock || pathname === "/app/chat") return;
    const next = pathname.startsWith("/app") ? `?next=${encodeURIComponent(pathname)}` : "";
    router.replace(`/auth/login${next}`);
  }, [authChecked, authenticated, mock, pathname, router]);

  React.useEffect(() => {
    if (authChecked && (authenticated || mock)) {
      setLoading(true);
      void refreshAll();
    }
  }, [authChecked, authenticated, mock, refreshAll, sessionUserId]);

  const selectBusiness = React.useCallback((businessId: string) => {
    if (selected.current === businessId) return;
    setSelection(businessId);
    storeBusiness(businessId);
    setLoading(true);
    setError(null);
    void loadBusinessDetails(businessId);
  }, [loadBusinessDetails, setSelection]);

  const liveMode = useLiveUpdates(
    authenticated || mock ? activeBusinessId : null,
    () => {
      void refreshLive();
    }
  );

  const markNotificationRead = React.useCallback(async (notificationId: string) => {
    const selection = selectionVersion.current;
    setNotifications((prev) =>
      prev.map((n) => (n.id === notificationId ? { ...n, read: true } : n))
    );
    try {
      const updated = await api.markNotificationRead(notificationId);
      if (selection !== selectionVersion.current) return;
      setNotifications((prev) =>
        prev.map((n) => (n.id === updated.id ? updated : n))
      );
    } catch {
      if (selection !== selectionVersion.current) return;
      setNotifications((prev) =>
        prev.map((n) => (n.id === notificationId ? { ...n, read: false } : n))
      );
    }
  }, []);

  const signOut = React.useCallback(async () => {
    const client = mock ? null : getSupabaseBrowserClient();
    if (client) {
      await client.auth.signOut();
    }
    storeBusiness(null);
    setUserEmail(null);
    setUserName(null);
    setUserProvider(null);
    setUserCreatedAt(null);
    setAuthenticated(false);
    clearWorkspaceData();
  }, [clearWorkspaceData, mock]);

  const unreadCount = React.useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications]
  );

  const contextValue = React.useMemo<WorkspaceContextValue>(
    () => ({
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
      userName,
      userProvider,
      userCreatedAt,
      selectBusiness,
      refreshAll,
      refreshLive,
      markNotificationRead,
      signOut,
    }),
    [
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
      mock,
      liveMode,
      userEmail,
      userName,
      userProvider,
      userCreatedAt,
      selectBusiness,
      refreshAll,
      refreshLive,
      markNotificationRead,
      signOut,
    ]
  );

  return (
    <WorkspaceContext.Provider value={contextValue}>
      {children}
    </WorkspaceContext.Provider>
  );
}

/** The active business bundle when a provider is present; components that can also render alone use this. */
export function useActiveBundleOptional(): BusinessBundle | null {
  return React.useContext(WorkspaceContext)?.activeBundle ?? null;
}

export function useWorkspace(): WorkspaceContextValue {
  const ctx = React.useContext(WorkspaceContext);
  if (!ctx) {
    throw new Error("useWorkspace debe usarse dentro de WorkspaceProvider.");
  }
  return ctx;
}
