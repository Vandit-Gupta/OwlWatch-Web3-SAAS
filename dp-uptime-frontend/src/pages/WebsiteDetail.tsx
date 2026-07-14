/**
 * WebsiteDetail — Full analytics dashboard for a single website.
 * Features: Uptime stats, SLA compliance, latency map, anomaly detection,
 * incident history, webhooks, public status page link.
 * Route: /website/:id
 */
import React, { useEffect, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { useAuth } from "@clerk/clerk-react";
import { useTheme } from "../hooks/ThemeContext";
import { apiFetch, getApiUrl } from "../context/api";
import toast, { Toaster } from "react-hot-toast";
import { ArrowLeft, Clock, AlertTriangle, Link2, Bell, Copy, CheckCircle, XCircle, Shield, MapPin, Zap } from "lucide-react";

export default function WebsiteDetail(): React.ReactElement {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { getToken } = useAuth();
  const { isDark } = useTheme();

  const [stats, setStats] = useState<any>(null);
  const [sla, setSla] = useState<any>(null);
  const [incidents, setIncidents] = useState<any[]>([]);
  const [anomalies, setAnomalies] = useState<any>(null);
  const [latencyMap, setLatencyMap] = useState<any[]>([]);
  const [webhooks, setWebhooks] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [webhookUrl, setWebhookUrl] = useState("");
  const [webhookType, setWebhookType] = useState<"discord" | "slack" | "custom">("discord");
  const [addingWebhook, setAddingWebhook] = useState(false);
  const [copied, setCopied] = useState(false);

  const apiBase = (import.meta.env.VITE_API_BASE ?? "http://localhost:5000").replace(/\/$/, "");
  const embedUrl = `${apiBase}/api/v1/status-page/${id}`;

  useEffect(() => { if (id) fetchAll(); }, [id]); // eslint-disable-line

  async function fetchAll() {
    setLoading(true);
    let token: string | null = null;
    try { token = await getToken(); } catch { /* */ }

    const [statsR, slaR, incR, anomR, latR, whR] = await Promise.all([
      apiFetch<any>(getApiUrl(`/uptime-stats?websiteId=${id}`), { method: "GET" }, token),
      apiFetch<any>(getApiUrl(`/sla?websiteId=${id}&target=99.9`), { method: "GET" }, token),
      apiFetch<any>(getApiUrl(`/incidents?websiteId=${id}&limit=20`), { method: "GET" }, token),
      apiFetch<any>(getApiUrl(`/anomalies?websiteId=${id}&hours=24`), { method: "GET" }, token),
      apiFetch<any>(getApiUrl(`/latency-map?websiteId=${id}`), { method: "GET" }, token),
      apiFetch<any>(getApiUrl(`/webhooks?websiteId=${id}`), { method: "GET" }, token),
    ]);

    if (statsR.data?.ok) setStats(statsR.data.stats);
    if (slaR.data?.ok) setSla(slaR.data.sla);
    if (incR.data?.ok) setIncidents(incR.data.incidents ?? []);
    if (anomR.data?.ok) setAnomalies(anomR.data);
    if (latR.data?.ok) setLatencyMap(latR.data.regions ?? []);
    if (whR.data?.ok) setWebhooks(whR.data.webhooks ?? []);
    setLoading(false);
  }

  async function handleAddWebhook() {
    if (!webhookUrl || !id) return;
    setAddingWebhook(true);
    let token: string | null = null;
    try { token = await getToken(); } catch { /* */ }
    const { status } = await apiFetch(getApiUrl("/webhooks"), { method: "POST", body: JSON.stringify({ websiteId: id, url: webhookUrl, type: webhookType }) }, token);
    if (status === 201) { toast.success("Webhook added"); setWebhookUrl(""); fetchAll(); }
    else toast.error("Failed to add webhook");
    setAddingWebhook(false);
  }

  async function handleDeleteWebhook(hookId: string) {
    let token: string | null = null;
    try { token = await getToken(); } catch { /* */ }
    await apiFetch(getApiUrl(`/webhooks/${hookId}`), { method: "DELETE" }, token);
    toast.success("Removed");
    fetchAll();
  }

  function copyEmbed() {
    navigator.clipboard.writeText(embedUrl);
    setCopied(true); setTimeout(() => setCopied(false), 2000);
    toast.success("Copied!");
  }

  function formatDuration(ms: number): string {
    if (ms < 60_000) return `${Math.round(ms / 1000)}s`;
    if (ms < 3_600_000) return `${Math.round(ms / 60_000)}m`;
    return `${(ms / 3_600_000).toFixed(1)}h`;
  }

  const card = isDark ? "bg-slate-800/60 border border-slate-700 rounded-xl p-5" : "bg-white border border-slate-200 rounded-xl p-5 shadow-sm";
  const t1 = isDark ? "text-white" : "text-slate-900";
  const t2 = isDark ? "text-slate-400" : "text-slate-600";
  const t3 = isDark ? "text-slate-500" : "text-slate-400";

  if (loading) return <div className={`min-h-screen flex items-center justify-center ${isDark ? "bg-slate-950" : "bg-gray-50"}`}><div className={t2}>Loading analytics...</div></div>;

  return (
    <div className={`min-h-screen ${isDark ? "bg-slate-950" : "bg-gray-50"} pb-16`}>
      <Toaster position="top-right" />
      <div className="max-w-5xl mx-auto px-6 pt-8">
        <button onClick={() => navigate("/tracker")} className={`flex items-center gap-2 mb-6 ${t2} hover:underline`}><ArrowLeft className="w-4 h-4" /> Back to Tracker</button>
        <h1 className={`text-2xl font-bold mb-8 ${t1}`}>Website Analytics</h1>

        {/* ========== UPTIME CARDS ========== */}
        {stats && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
            {[{ label: "24h", val: stats.uptime24h }, { label: "7d", val: stats.uptime7d }, { label: "30d", val: stats.uptime30d }].map(({ label, val }) => (
              <div key={label} className={card}>
                <div className={`text-sm ${t2} mb-1`}>Uptime ({label})</div>
                <div className={`text-3xl font-bold ${val >= 99.5 ? "text-green-500" : val >= 95 ? "text-yellow-500" : "text-red-500"}`}>{val.toFixed(2)}%</div>
              </div>
            ))}
          </div>
        )}

        {/* ========== RESPONSE TIME PERCENTILES ========== */}
        {stats && (
          <div className={`${card} mb-6`}>
            <h2 className={`text-lg font-semibold mb-4 flex items-center gap-2 ${t1}`}><Clock className="w-5 h-5" /> Response Time Percentiles (24h)</h2>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              {[{ l: "Avg", v: stats.responseTime.avg, c: t1 }, { l: "P50", v: stats.responseTime.p50, c: t1 }, { l: "P95", v: stats.responseTime.p95, c: "text-yellow-500" }, { l: "P99", v: stats.responseTime.p99, c: "text-red-500" }].map(({ l, v, c }) => (
                <div key={l}><div className={`text-xs uppercase ${t3}`}>{l}</div><div className={`text-xl font-bold ${c}`}>{v}ms</div></div>
              ))}
            </div>
          </div>
        )}

        {/* ========== SLA COMPLIANCE ========== */}
        {sla && (
          <div className={`${card} mb-6`}>
            <h2 className={`text-lg font-semibold mb-4 flex items-center gap-2 ${t1}`}><Shield className="w-5 h-5" /> SLA Compliance (target: {sla.target}%)</h2>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mb-4">
              <div><div className={`text-xs ${t3}`}>Actual</div><div className={`text-xl font-bold ${sla.meetsSLA ? "text-green-500" : "text-red-500"}`}>{sla.actual}%</div></div>
              <div><div className={`text-xs ${t3}`}>Status</div><div className={`text-xl font-bold ${sla.status === "healthy" ? "text-green-500" : sla.status === "at_risk" ? "text-yellow-500" : "text-red-500"}`}>{sla.status.replace("_", " ")}</div></div>
              <div><div className={`text-xs ${t3}`}>Downtime Used</div><div className={`text-lg font-bold ${t1}`}>{sla.usedDowntimeMinutes}m</div></div>
              <div><div className={`text-xs ${t3}`}>Budget Left</div><div className={`text-lg font-bold ${sla.remainingDowntimeMinutes > 0 ? "text-green-500" : "text-red-500"}`}>{sla.remainingDowntimeMinutes}m</div></div>
            </div>
            <div className={`text-sm ${t2}`}>Projected month-end: <span className="font-semibold">{sla.projectedMonthEnd}%</span></div>
          </div>
        )}

        {/* ========== ANOMALY DETECTION ========== */}
        {anomalies && (
          <div className={`${card} mb-6`}>
            <h2 className={`text-lg font-semibold mb-4 flex items-center gap-2 ${t1}`}><Zap className="w-5 h-5" /> Anomaly Detection (24h)</h2>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mb-4">
              <div><div className={`text-xs ${t3}`}>Mean Latency</div><div className={`text-lg font-bold ${t1}`}>{anomalies.baseline.mean}ms</div></div>
              <div><div className={`text-xs ${t3}`}>Std Dev</div><div className={`text-lg font-bold ${t1}`}>{anomalies.baseline.stddev}ms</div></div>
              <div><div className={`text-xs ${t3}`}>Threshold</div><div className={`text-lg font-bold text-yellow-500`}>{anomalies.baseline.threshold}ms</div></div>
              <div><div className={`text-xs ${t3}`}>Anomalies Found</div><div className={`text-lg font-bold ${anomalies.anomalyCount > 0 ? "text-red-500" : "text-green-500"}`}>{anomalies.anomalyCount}</div></div>
            </div>
            {anomalies.anomalies.length > 0 && (
              <div className="space-y-1 max-h-40 overflow-y-auto">
                {anomalies.anomalies.slice(0, 10).map((a: any, i: number) => (
                  <div key={i} className={`flex justify-between text-sm py-1 px-2 rounded ${isDark ? "bg-red-900/20" : "bg-red-50"}`}>
                    <span className={t2}>{new Date(a.timestamp).toLocaleTimeString()}</span>
                    <span className="text-red-500 font-medium">{a.latency}ms ({a.deviation}σ)</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* ========== LATENCY MAP ========== */}
        {latencyMap.length > 0 && (
          <div className={`${card} mb-6`}>
            <h2 className={`text-lg font-semibold mb-4 flex items-center gap-2 ${t1}`}><MapPin className="w-5 h-5" /> Geo-Distributed Latency</h2>
            <div className="space-y-2">
              {latencyMap.map((r: any, i: number) => (
                <div key={i} className={`flex items-center justify-between py-2 px-3 rounded ${isDark ? "bg-slate-700/40" : "bg-slate-50"}`}>
                  <div className="flex items-center gap-3">
                    <MapPin className={`w-4 h-4 ${t2}`} />
                    <span className={`text-sm font-medium ${t1}`}>{r.location}</span>
                  </div>
                  <div className="flex items-center gap-4 text-sm">
                    <span className={t2}>{r.checks} checks</span>
                    <span className={`font-medium ${r.avgLatency < 200 ? "text-green-500" : r.avgLatency < 500 ? "text-yellow-500" : "text-red-500"}`}>{r.avgLatency}ms</span>
                    <span className={r.uptime >= 99 ? "text-green-500" : "text-yellow-500"}>{r.uptime}%</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* ========== QUICK STATS ========== */}
        {stats && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mb-6">
            <div className={card}><div className={`text-xs ${t3}`}>Total Checks</div><div className={`text-lg font-bold ${t1}`}>{stats.totalChecks.toLocaleString()}</div></div>
            <div className={card}><div className={`text-xs ${t3}`}>Good</div><div className="text-lg font-bold text-green-500">{stats.goodChecks.toLocaleString()}</div></div>
            <div className={card}><div className={`text-xs ${t3}`}>Bad</div><div className="text-lg font-bold text-red-500">{stats.badChecks}</div></div>
            <div className={card}><div className={`text-xs ${t3}`}>Streak</div><div className={`text-lg font-bold ${t1}`}>{stats.currentStreak} ✓</div></div>
          </div>
        )}

        {/* ========== INCIDENTS ========== */}
        <div className={`${card} mb-6`}>
          <h2 className={`text-lg font-semibold mb-4 flex items-center gap-2 ${t1}`}><AlertTriangle className="w-5 h-5" /> Incident History</h2>
          {incidents.length === 0 ? <p className={t2}>No incidents — great!</p> : (
            <div className="space-y-2 max-h-60 overflow-y-auto">
              {incidents.map((inc: any, i: number) => (
                <div key={i} className={`flex items-center justify-between py-2 px-3 rounded ${isDark ? "bg-slate-700/40" : "bg-slate-50"}`}>
                  <div className="flex items-center gap-3">
                    {inc.resolved ? <CheckCircle className="w-4 h-4 text-green-500" /> : <XCircle className="w-4 h-4 text-red-500 animate-pulse" />}
                    <div><div className={`text-sm ${t1}`}>{new Date(inc.startedAt).toLocaleString()}</div><div className={`text-xs ${t3}`}>{inc.badChecks} failed</div></div>
                  </div>
                  <div className="text-right">
                    <div className={`text-sm font-medium ${inc.resolved ? "text-green-500" : "text-red-500"}`}>{inc.resolved ? "Resolved" : "Ongoing"}</div>
                    <div className={`text-xs ${t3}`}>{formatDuration(inc.durationMs)}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* ========== WEBHOOKS ========== */}
        <div className={`${card} mb-6`}>
          <h2 className={`text-lg font-semibold mb-4 flex items-center gap-2 ${t1}`}><Bell className="w-5 h-5" /> Webhook Notifications</h2>
          {webhooks.length > 0 && (
            <div className="space-y-2 mb-4">
              {webhooks.map((wh: any) => (
                <div key={wh._id} className={`flex items-center justify-between py-2 px-3 rounded ${isDark ? "bg-slate-700/40" : "bg-slate-50"}`}>
                  <div className="flex items-center gap-2 min-w-0">
                    <span className={`text-xs px-2 py-0.5 rounded font-medium ${wh.type === "discord" ? "bg-indigo-500/20 text-indigo-400" : wh.type === "slack" ? "bg-green-500/20 text-green-400" : "bg-slate-500/20 text-slate-400"}`}>{wh.type}</span>
                    <span className={`text-sm truncate ${t2}`}>{wh.url.slice(0, 50)}...</span>
                  </div>
                  <button onClick={() => handleDeleteWebhook(wh._id)} className="text-red-400 text-xs">Remove</button>
                </div>
              ))}
            </div>
          )}
          <div className="flex gap-2">
            <select value={webhookType} onChange={(e) => setWebhookType(e.target.value as any)} className={`px-3 py-2 rounded text-sm border ${isDark ? "bg-slate-700 text-white border-slate-600" : "bg-white text-slate-900 border-slate-300"}`}>
              <option value="discord">Discord</option>
              <option value="slack">Slack</option>
              <option value="custom">Custom</option>
            </select>
            <input value={webhookUrl} onChange={(e) => setWebhookUrl(e.target.value)} placeholder="https://discord.com/api/webhooks/..." className={`flex-1 px-3 py-2 rounded text-sm border ${isDark ? "bg-slate-700 text-white border-slate-600 placeholder-slate-500" : "bg-white text-slate-900 border-slate-300"}`} />
            <button onClick={handleAddWebhook} disabled={!webhookUrl || addingWebhook} className="px-4 py-2 rounded text-sm font-medium bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50">{addingWebhook ? "..." : "Add"}</button>
          </div>
        </div>

        {/* ========== PUBLIC STATUS PAGE ========== */}
        <div className={card}>
          <h2 className={`text-lg font-semibold mb-4 flex items-center gap-2 ${t1}`}><Link2 className="w-5 h-5" /> Public Status Page</h2>
          <p className={`text-sm mb-3 ${t2}`}>Share this URL for read-only public uptime status (90-day history).</p>
          <div className="flex gap-2">
            <input readOnly value={embedUrl} className={`flex-1 px-3 py-2 rounded text-sm font-mono border ${isDark ? "bg-slate-700 text-slate-300 border-slate-600" : "bg-slate-50 text-slate-700 border-slate-300"}`} />
            <button onClick={copyEmbed} className={`px-4 py-2 rounded text-sm font-medium ${copied ? "bg-green-600" : "bg-slate-600"} text-white`}>{copied ? <CheckCircle className="w-4 h-4" /> : <Copy className="w-4 h-4" />}</button>
          </div>
        </div>
      </div>
    </div>
  );
}
