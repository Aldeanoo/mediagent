"use client";

import { useEffect, useRef, useState } from "react";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { isMockMode } from "@/lib/env";

export type LiveConnectionMode = "mock" | "realtime" | "polling";

/**
 * Subscribes to Supabase Realtime changes on `jobs`, `contents`, and `notifications`
 * for the active business, falling back cleanly to periodic polling if Supabase is
 * unconfigured or Realtime cannot connect.
 */
export function useLiveUpdates(
  businessId: string | null,
  onRefresh: () => void,
  pollIntervalMs = 15_000
): LiveConnectionMode {
  const [mode, setMode] = useState<LiveConnectionMode>(
    isMockMode() ? "mock" : "polling"
  );
  const refreshRef = useRef(onRefresh);

  useEffect(() => {
    refreshRef.current = onRefresh;
  }, [onRefresh]);

  useEffect(() => {
    if (!businessId) return;

    if (isMockMode()) {
      setMode("mock");
      return;
    }

    const supabase = getSupabaseBrowserClient();
    let fallbackTimer: ReturnType<typeof setInterval> | null = null;

    const startPolling = () => {
      if (fallbackTimer) return;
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
        () => refreshRef.current()
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "contents",
          filter: `business_id=eq.${businessId}`,
        },
        () => refreshRef.current()
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "notifications",
          filter: `business_id=eq.${businessId}`,
        },
        () => refreshRef.current()
      )
      .subscribe((status) => {
        if (status === "SUBSCRIBED") {
          setMode("realtime");
          if (fallbackTimer) {
            clearInterval(fallbackTimer);
            fallbackTimer = null;
          }
        } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
          startPolling();
        }
      });

    // Keep a gentle safety poll even when Realtime is warming up.
    const safetyTimeout = setTimeout(() => {
      setMode((current) => {
        if (current !== "realtime") {
          startPolling();
        }
        return current;
      });
    }, 5_000);

    return () => {
      clearTimeout(safetyTimeout);
      if (fallbackTimer) clearInterval(fallbackTimer);
      void supabase.removeChannel(channel);
    };
  }, [businessId, pollIntervalMs]);

  return mode;
}
