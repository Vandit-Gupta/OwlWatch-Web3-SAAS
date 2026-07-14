/**
 * GET /api/v1/uptime-stats?websiteId=xxx
 * 
 * Returns detailed uptime statistics:
 * - Uptime percentage (24h, 7d, 30d)
 * - Response time percentiles (P50, P95, P99)
 * - Total checks, good/bad counts
 * - Current streak (consecutive good checks)
 * - Average response time
 */
import { RequestHandler } from "express";
import mongoose from "mongoose";

const GetUptimeStatsController: RequestHandler = async (req, res) => {
  try {
    const websiteId = String(req.query.websiteId ?? "").trim();
    if (!websiteId) {
      res.status(400).json({ ok: false, error: "websiteId required" });
      return;
    }

    const WebsiteTickModel = mongoose.connection.models.WebsiteTick;
    if (!WebsiteTickModel) {
      res.status(500).json({ ok: false, error: "server misconfiguration" });
      return;
    }

    const now = new Date();
    const day = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    const week = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    const month = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

    // Fetch all ticks in last 30 days
    const ticks = await WebsiteTickModel
      .find({ websiteId, createdAt: { $gte: month } })
      .sort({ createdAt: -1 })
      .lean() as any[];

    function computeUptime(ticksArr: any[]): number {
      if (ticksArr.length === 0) return 100;
      const good = ticksArr.filter((t: any) => t.status === "Good").length;
      return (good / ticksArr.length) * 100;
    }

    function computePercentile(latencies: number[], p: number): number {
      if (latencies.length === 0) return 0;
      const sorted = [...latencies].sort((a, b) => a - b);
      const idx = Math.ceil((p / 100) * sorted.length) - 1;
      return sorted[Math.max(0, idx)];
    }

    const ticks24h = ticks.filter((t: any) => new Date(t.createdAt) >= day);
    const ticks7d = ticks.filter((t: any) => new Date(t.createdAt) >= week);

    const allLatencies = ticks.filter((t: any) => t.status === "Good").map((t: any) => t.latency);
    const latencies24h = ticks24h.filter((t: any) => t.status === "Good").map((t: any) => t.latency);

    // Current streak (consecutive good checks from most recent)
    let currentStreak = 0;
    for (const tick of ticks) { // already sorted newest first
      if (tick.status === "Good") currentStreak++;
      else break;
    }

    const totalChecks = ticks.length;
    const goodChecks = ticks.filter((t: any) => t.status === "Good").length;
    const badChecks = totalChecks - goodChecks;

    res.json({
      ok: true,
      stats: {
        uptime24h: Number(computeUptime(ticks24h).toFixed(3)),
        uptime7d: Number(computeUptime(ticks7d).toFixed(3)),
        uptime30d: Number(computeUptime(ticks).toFixed(3)),
        responseTime: {
          p50: computePercentile(latencies24h, 50),
          p95: computePercentile(latencies24h, 95),
          p99: computePercentile(latencies24h, 99),
          avg: latencies24h.length > 0 ? Math.round(latencies24h.reduce((a, b) => a + b, 0) / latencies24h.length) : 0,
        },
        totalChecks,
        goodChecks,
        badChecks,
        currentStreak,
        lastCheckedAt: ticks.length > 0 ? ticks[0].createdAt : null,
      },
    });
  } catch (err) {
    console.error("[GetUptimeStats] error:", err);
    res.status(500).json({ ok: false, error: "internal" });
  }
};

export default GetUptimeStatsController;
