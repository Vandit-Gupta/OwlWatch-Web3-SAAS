/**
 * useWebsites — Hook for fetching and managing user's monitored websites.
 * Polls every 60s and provides refresh capability.
 */
import { useAuth } from "@clerk/clerk-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { apiFetch, getApiUrl } from "../context/api";

export interface WebsiteTick {
  id: string;
  websiteId: string;
  validatorId: string;
  createdAt: string;
  status: "Good" | "Bad";
  latency: number;
}

export interface Website {
  id: string;
  url: string;
  userId: string;
  disabled: boolean;
  ticks: WebsiteTick[];
  createdAt: string;
  updatedAt: string;
}

export interface ProcessedWebsite extends Website {
  uptimePercentage: number;
  lastChecked: string | null;
  avgLatency: number | null;
}

const POLL_INTERVAL_MS = 60_000;

export function useWebsites() {
  const { getToken } = useAuth();
  const [websites, setWebsites] = useState<ProcessedWebsite[]>([]);
  const [loading, setLoading] = useState(false);
  const mountedRef = useRef(true);

  const refreshWebsites = useCallback(async () => {
    setLoading(true);
    try {
      let token: string | null = null;
      try { token = await getToken(); } catch { token = null; }

      if (!token) {
        console.warn("[useWebsites] No auth token — skipping fetch");
        setLoading(false);
        return;
      }

      const url = getApiUrl("/get-all-websites");
      const { status, data, error } = await apiFetch<{ websites?: any[] }>(url, { method: "GET" }, token);

      if (!mountedRef.current) return;

      if (status !== 200 || !data) {
        console.warn("[useWebsites] Fetch failed:", error);
        setWebsites([]);
        return;
      }

      const raw = data.websites ?? (Array.isArray(data) ? data : []);
      if (!Array.isArray(raw)) {
        setWebsites([]);
        return;
      }

      const processed: ProcessedWebsite[] = raw.map((w: any) => {
        const ticks: WebsiteTick[] = (w.ticks ?? []).map((t: any) => ({
          id: t._id ?? t.id,
          websiteId: t.websiteId,
          validatorId: t.validatorId,
          createdAt: t.createdAt,
          status: t.status,
          latency: t.latency,
        }));

        const total = ticks.length;
        const good = ticks.filter((t) => t.status === "Good").length;
        const uptimePercentage = total > 0 ? (good / total) * 100 : 100;
        const lastChecked = total > 0 ? ticks[ticks.length - 1].createdAt : null;
        const avgLatency = total > 0
          ? ticks.reduce((sum, t) => sum + (t.latency ?? 0), 0) / total
          : null;

        return {
          id: w._id ?? w.id,
          url: w.url,
          userId: w.userId,
          disabled: w.disabled ?? false,
          createdAt: w.createdAt,
          updatedAt: w.updatedAt,
          ticks,
          uptimePercentage,
          lastChecked,
          avgLatency,
        };
      });

      setWebsites(processed);
    } catch (err: any) {
      console.error("[useWebsites] Error:", err);
      if (mountedRef.current) setWebsites([]);
    } finally {
      if (mountedRef.current) setLoading(false);
    }
  }, [getToken]);

  useEffect(() => {
    mountedRef.current = true;
    refreshWebsites();
    const interval = setInterval(refreshWebsites, POLL_INTERVAL_MS);
    return () => {
      mountedRef.current = false;
      clearInterval(interval);
    };
  }, [refreshWebsites]);

  return { websites, refreshWebsites, loading };
}
