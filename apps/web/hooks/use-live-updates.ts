"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { isMockMode } from "@/lib/env";

export type LiveConnectionMode = "mock" | "realtime" | "polling" | "offline";

function subscribeOnlineStatus(onChange: () => void): () => void {
  window.addEventListener("online", onChange);
  window.addEventListener("offline", onChange);
  return () => {
    window.removeEventListener("online", onChange);
    window.removeEventListener("offline", onChange);
  };
}

const getOnlineSnapshot = () => window.navigator.onLine;
const getServerOnlineSnapshot = () => true;

/**
 * Subscribes to Supabase Realtime changes on `jobs`, `contents`, and `notifications`
 * for the active business, falling back cleanly to periodic polling if Supabase is
 * unconfigured or Realtime cannot connect, and reflecting browser offline state.
 */
export function useLiveUpdates(
  businessId: string | null,
  onRefresh: () => void,
  pollIntervalMs = 15_000
): LiveConnectionMode {
  const [mode, setMode] = useState<LiveConnectionMode>(
    isMockMode() ? "mock" : "polling"
  );
  const isOnline = useSyncExternalStore(
    subscribeOnlineStatus,
    getOnlineSnapshot,
    getServerOnlineSnapshot
  );
  const refreshRef = useRef(onRefresh);

  useEffect(() => {
    refreshRef.current = onRefresh;
  }, [onRefresh]);

  // Refetch as soon as the browser comes back online.
  useEffect(() => {
    if (isMockMode()) return;
    const handleOnline = () => refreshRef.current();
    window.addEventListener("online", handleOnline);
    return () => window.removeEventListener("online", handleOnline);
  }, []);

  useEffect(() => {
    if (!businessId) return;

    // Demo mode never subscribes; the initial state is already "mock".
    if (isMockMode()) return;

    const supabase = getSupabaseBrowserClient();
    let active = true;
    let connected = false;
    let fallbackTimer: ReturnType<typeof setInterval> | null = null;

    const startPolling = () => {
      if (!active || connected || fallbackTimer) return;
      setMode("polling");
      fallbackTimer = setInterval(() => {
        refreshRef.current();
      }, pollIntervalMs);
    };

    if (!supabase) {
      startPolling();
      return () => {
        if (fallbackTimer) clearInterval(fallbackTimer);
      };
    }

    const channel = supabase
      .channel(`mos-live-${businessId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "jobs",
          filter: `business_id=eq.${businessId}`,
        },
        () => { if (active) refreshRef.current(); }
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "contents",
          filter: `business_id=eq.${businessId}`,
        },
        () => { if (active) refreshRef.current(); }
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "notifications",
          filter: `business_id=eq.${businessId}`,
        },
        () => { if (active) refreshRef.current(); }
      )
      .subscribe((status) => {
        if (!active) return;
        if (status === "SUBSCRIBED") {
          connected = true;
          setMode("realtime");
          refreshRef.current();
          if (fallbackTimer) {
            clearInterval(fallbackTimer);
            fallbackTimer = null;
          }
        } else {
          connected = false;
          startPolling();
        }
      });

    const safetyTimeout = setTimeout(startPolling, 5_000);

    return () => {
      active = false;
      clearTimeout(safetyTimeout);
      if (fallbackTimer) clearInterval(fallbackTimer);
      void supabase.removeChannel(channel);
    };
  }, [businessId, pollIntervalMs]);

  if (!isMockMode() && !isOnline) return "offline";
  return mode;
}
