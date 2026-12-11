"use client";

import { useEffect, useRef, useState } from "react";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { isMockMode } from "@/lib/env";

export type LiveConnectionMode = "mock" | "realtime" | "polling" | "offline";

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
  const [isOnline, setIsOnline] = useState(true);
  const refreshRef = useRef(onRefresh);

  useEffect(() => {
    refreshRef.current = onRefresh;
  }, [onRefresh]);

  useEffect(() => {
    if (isMockMode() || typeof window === "undefined") return;
    setIsOnline(window.navigator.onLine);
    const handleOnline = () => {
      setIsOnline(true);
      refreshRef.current();
    };
    const handleOffline = () => setIsOnline(false);
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, []);

  useEffect(() => {
    if (!businessId) return;

    if (isMockMode()) {
      setMode("mock");
      return;
    }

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
