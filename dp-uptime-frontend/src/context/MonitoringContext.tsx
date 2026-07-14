/**
 * MonitoringContext — Global WebSocket monitoring state.
 * 
 * Key behaviors:
 * - Auto-registers validator if not in DB before connecting
 * - Persists monitoring intent in sessionStorage
 * - Auto-reconnects on reload
 * - Stops retrying if Hub rejects
 * - Guards against publicKey flickering
 */
import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { useAuth } from "@clerk/clerk-react";
import { apiFetch, getApiUrl } from "./api";
import { usePhantom } from "./PhantomWalletContext";

const WS_URL = import.meta.env.VITE_WS_URL ?? "ws://localhost:8081";
const LAMPORTS_PER_SOL = 1_000_000_000;
const EARNINGS_POLL_MS = 8_000;
const PING_INTERVAL_MS = 25_000;
const MAX_POINTS = 500;
const MAX_RECONNECT_MS = 30_000;

function sKey(pk: string, s: string) { return `mon_${pk.slice(0, 8)}_${s}`; }
function ssGet<T>(pk: string, key: string, fb: T): T { try { const r = sessionStorage.getItem(sKey(pk, key)); return r ? JSON.parse(r) : fb; } catch { return fb; } }
function ssSet(pk: string, key: string, val: any) { try { sessionStorage.setItem(sKey(pk, key), JSON.stringify(val)); } catch {} }

export interface EarningPoint { time: string; value: number; }

interface MonitoringContextValue {
  isMonitoring: boolean;
  livePoints: EarningPoint[];
  pendingPayoutsSol: number | null;
  validatorsCount: number | null;
  startMonitoring: () => void;
  stopMonitoring: () => void;
  withdraw: () => Promise<boolean>;
}

const MonitoringContext = createContext<MonitoringContextValue | undefined>(undefined);

function getTabId(): string {
  try { let id = sessionStorage.getItem("__tab_id"); if (!id) { id = crypto.randomUUID?.() ?? `t-${Date.now()}`; sessionStorage.setItem("__tab_id", id); } return id; } catch { return `t-${Date.now()}`; }
}

export const MonitoringProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { getToken } = useAuth();
  const phantom = (() => { try { return usePhantom(); } catch { return null; } })();
  const publicKey = phantom?.address ?? null;

  const [isMonitoring, setIsMonitoring] = useState(false);
  const [livePoints, setLivePoints] = useState<EarningPoint[]>([]);
  const [pendingPayoutsSol, setPendingPayoutsSol] = useState<number | null>(null);
  const [validatorsCount, setValidatorsCount] = useState<number | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const pingTimer = useRef<number | null>(null);
  const reconnectTimer = useRef<number | null>(null);
  const pollTimer = useRef<number | null>(null);
  const backoff = useRef(2000);
  const tabId = useRef(getTabId());
  const wantMonitoring = useRef(false);
  const hubRejected = useRef(false);
  const lastPk = useRef<string | null>(null);
  const initDone = useRef(false);

  // Keep lastPk in sync
  useEffect(() => { lastPk.current = publicKey; }, [publicKey]);

  function killWs() {
    if (pingTimer.current) { clearInterval(pingTimer.current); pingTimer.current = null; }
    if (reconnectTimer.current) { clearTimeout(reconnectTimer.current); reconnectTimer.current = null; }
    if (pollTimer.current) { clearInterval(pollTimer.current); pollTimer.current = null; }
    if (wsRef.current) {
      const ws = wsRef.current; wsRef.current = null;
      try { ws.onclose = null; ws.onerror = null; ws.onmessage = null; ws.close(); } catch {}
    }
  }

  useEffect(() => () => { wantMonitoring.current = false; killWs(); }, []);

  // Restore on publicKey change
  useEffect(() => {
    if (publicKey === lastPk.current && initDone.current) return;
    initDone.current = true;
    if (!publicKey) { wantMonitoring.current = false; killWs(); setIsMonitoring(false); setLivePoints([]); setPendingPayoutsSol(null); return; }
    const pts = ssGet<EarningPoint[]>(publicKey, "pts", []);
    const pay = ssGet<number | null>(publicKey, "pay", null);
    if (pts.length) setLivePoints(pts);
    if (pay !== null) setPendingPayoutsSol(pay);
    if (ssGet(publicKey, "on", false)) { wantMonitoring.current = true; hubRejected.current = false; backoff.current = 2000; openWs(publicKey); }
    else { doFetchEarnings(publicKey); }
  }, [publicKey]); // eslint-disable-line

  useEffect(() => { if (lastPk.current && livePoints.length > 0) ssSet(lastPk.current, "pts", livePoints.slice(-80)); }, [livePoints]);
  useEffect(() => { if (lastPk.current && pendingPayoutsSol !== null) ssSet(lastPk.current, "pay", pendingPayoutsSol); }, [pendingPayoutsSol]);

  // ---- API helpers ----
  async function getAuthToken(): Promise<string | null> {
    try { return await getToken(); } catch { return null; }
  }

  async function ensureValidatorExists(pk: string): Promise<boolean> {
    const token = await getAuthToken();
    // Check if validator exists
    const { status } = await apiFetch(getApiUrl(`/validator?publicKey=${encodeURIComponent(pk)}`), { method: "GET" }, token);
    if (status === 200) return true;
    // Auto-register
    const { status: createStatus } = await apiFetch(getApiUrl("/create-validator"), { method: "POST", body: JSON.stringify({ publicKey: pk, location: "Browser", ip: "0.0.0.0" }) }, token);
    return createStatus === 201 || createStatus === 200 || createStatus === 409; // 409 = already exists
  }

  async function markOnline(pk: string, online: boolean) {
    try { const token = await getAuthToken(); await apiFetch(getApiUrl(`/${online ? "change-to-online" : "change-to-offline"}?publicKey=${encodeURIComponent(pk)}`), { method: "POST" }, token); } catch {}
  }

  async function doFetchEarnings(pk: string) {
    try {
      const token = await getAuthToken();
      const { data } = await apiFetch<any>(getApiUrl(`/validator-earnings?publicKey=${encodeURIComponent(pk)}&range=day`), { method: "GET" }, token);
      if (data?.ok) {
        if (Array.isArray(data.points)) setLivePoints(data.points.map((p: any) => ({ time: p.time, value: Number(p.sol || 0) })));
        if (data.pendingPayouts?.sol != null) setPendingPayoutsSol(Number(data.pendingPayouts.sol));
      }
    } catch {}
  }

  // ---- WebSocket ----
  function openWs(pk: string) {
    if (!pk) return;
    if (wsRef.current && (wsRef.current.readyState === WebSocket.OPEN || wsRef.current.readyState === WebSocket.CONNECTING)) return;
    killWs();

    console.log("[Monitor] Opening WS to", WS_URL, "for", pk.slice(0, 8));
    const ws = new WebSocket(WS_URL);
    wsRef.current = ws;

    ws.onopen = () => {
      if (wsRef.current !== ws) return;
      console.log("[Monitor] WS connected, subscribing...");
      setIsMonitoring(true);
      backoff.current = 2000;
      hubRejected.current = false;
      ws.send(JSON.stringify({ type: "subscribe_earnings", data: { publicKey: pk, tabId: tabId.current } }));
      pingTimer.current = window.setInterval(() => { if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: "ping", data: { ts: Date.now() } })); }, PING_INTERVAL_MS);
      if (pollTimer.current) { clearInterval(pollTimer.current); pollTimer.current = null; }
    };

    ws.onmessage = async (ev) => {
      if (wsRef.current !== ws) return;
      try {
        const msg = JSON.parse(ev.data);
        console.log("[Monitor] WS msg:", msg.type, msg.data?.ok !== undefined ? `ok=${msg.data.ok}` : "");

        if (msg.type === "subscribed") {
          if (msg.data?.ok) {
            console.log("[Monitor] ✅ Subscribed successfully");
          } else {
            console.warn("[Monitor] ❌ Subscription rejected:", msg.data?.error);
            hubRejected.current = true;
            wantMonitoring.current = false;
            setIsMonitoring(false);
            ssSet(pk, "on", false);
            ws.onclose = null;
            ws.close();
            wsRef.current = null;
          }
          return;
        }

        if (msg.type === "earning") {
          const sol = Number(msg.data?.value || 0) / LAMPORTS_PER_SOL;
          console.log("[Monitor] 💰 Earning received:", sol, "SOL");
          setLivePoints(prev => [...prev.slice(-(MAX_POINTS - 1)), { time: new Date(msg.data?.time || Date.now()).toISOString(), value: sol }]);
          if (msg.data?.pendingPayouts != null) setPendingPayoutsSol(Number(msg.data.pendingPayouts) / LAMPORTS_PER_SOL);
          return;
        }

        if (msg.type === "validate") {
          const { url, callbackId, websiteId } = msg.data ?? {};
          if (!url || !callbackId) return;
          // Quick check
          const start = Date.now();
          let ok = false;
          try {
            const c = new AbortController();
            const t = setTimeout(() => c.abort(), 5000);
            await fetch(url, { method: "HEAD", mode: "no-cors", signal: c.signal });
            clearTimeout(t);
            ok = true;
          } catch { ok = false; }
          const latency = Date.now() - start;
          console.log(`[Monitor] Validated ${url} -> ${ok ? "Good" : "Bad"} (${latency}ms)`);
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: "validate", data: { callbackId, websiteId, status: ok ? "Good" : "Bad", latency } }));
          }
          return;
        }

        if (msg.type === "pong" || msg.type === "duplicate_detected") return;
      } catch (err) { console.error("[Monitor] WS msg error:", err); }
    };

    ws.onclose = () => {
      console.log("[Monitor] WS closed. want=", wantMonitoring.current, "rejected=", hubRejected.current);
      if (wsRef.current === ws) wsRef.current = null;
      if (pingTimer.current) { clearInterval(pingTimer.current); pingTimer.current = null; }
      if (wantMonitoring.current && !hubRejected.current) {
        setIsMonitoring(false);
        reconnectTimer.current = window.setTimeout(() => { if (wantMonitoring.current && !hubRejected.current && lastPk.current) openWs(lastPk.current); }, backoff.current);
        backoff.current = Math.min(MAX_RECONNECT_MS, Math.round(backoff.current * 1.5));
        if (!pollTimer.current) pollTimer.current = window.setInterval(() => { if (lastPk.current) doFetchEarnings(lastPk.current); }, EARNINGS_POLL_MS);
      } else {
        setIsMonitoring(false);
      }
    };

    ws.onerror = (e) => { console.error("[Monitor] WS error:", e); };
  }

  // ---- Public API ----
  const startMonitoring = useCallback(async () => {
    const pk = lastPk.current;
    if (!pk) { console.warn("[Monitor] No publicKey"); return; }

    console.log("[Monitor] Starting monitoring for", pk.slice(0, 8));

    // Ensure validator is registered in backend DB before connecting to Hub
    const exists = await ensureValidatorExists(pk);
    if (!exists) { console.error("[Monitor] Failed to ensure validator exists"); return; }

    wantMonitoring.current = true;
    hubRejected.current = false;
    backoff.current = 2000;
    ssSet(pk, "on", true);
    markOnline(pk, true);
    openWs(pk);
    doFetchEarnings(pk);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const stopMonitoring = useCallback(() => {
    const pk = lastPk.current;
    wantMonitoring.current = false;
    hubRejected.current = false;
    killWs();
    setIsMonitoring(false);
    if (pk) { ssSet(pk, "on", false); markOnline(pk, false); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const withdraw = useCallback(async (): Promise<boolean> => {
    const pk = lastPk.current;
    if (!pk) return false;
    try {
      const token = await getAuthToken();
      const { status, data } = await apiFetch(getApiUrl("/withdraw"), { method: "POST", body: JSON.stringify({ publicKey: pk }) }, token);
      if (status === 200 && data?.ok) { setPendingPayoutsSol(0); ssSet(pk, "pay", 0); return true; }
      return false;
    } catch { return false; }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Validators count
  useEffect(() => {
    let alive = true;
    async function poll() {
      try {
        const token = await getAuthToken();
        const { data } = await apiFetch<any>(getApiUrl("/get-all-validator"), { method: "GET" }, token);
        if (!alive) return;
        if (data) { if (typeof data.count === "number") setValidatorsCount(data.count); else if (Array.isArray(data.validators)) setValidatorsCount(data.validators.length); else if (Array.isArray(data)) setValidatorsCount(data.length); }
      } catch {}
    }
    poll(); const t = setInterval(poll, 30_000);
    return () => { alive = false; clearInterval(t); };
  }, [getToken]); // eslint-disable-line

  return (
    <MonitoringContext.Provider value={{ isMonitoring, livePoints, pendingPayoutsSol, validatorsCount, startMonitoring, stopMonitoring, withdraw }}>
      {children}
    </MonitoringContext.Provider>
  );
};

export function useMonitoring(): MonitoringContextValue {
  const ctx = useContext(MonitoringContext);
  if (!ctx) throw new Error("useMonitoring must be used within MonitoringProvider");
  return ctx;
}
