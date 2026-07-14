/**
 * GET /api/v1/status-page/:websiteId
 * 
 * PUBLIC endpoint (no auth) — Returns a public status summary for embedding.
 * Useful for status badges, public status pages, or API consumers.
 */
import { RequestHandler } from "express";
import mongoose from "mongoose";

const StatusPageController: RequestHandler = async (req, res) => {
  try {
    const websiteId = String(req.params.websiteId ?? "").trim();
    if (!websiteId || !mongoose.Types.ObjectId.isValid(websiteId)) {
      res.status(400).json({ ok: false, error: "invalid websiteId" });
      return;
    }

    const WebsiteModel = mongoose.connection.models.Website;
    const WebsiteTickModel = mongoose.connection.models.WebsiteTick;
    if (!WebsiteModel || !WebsiteTickModel) {
      res.status(500).json({ ok: false, error: "server misconfiguration" });
      return;
    }

    const website: any = await WebsiteModel.findById(websiteId).lean();
    if (!website || website.disabled) {
      res.status(404).json({ ok: false, error: "website not found" });
      return;
    }

    // Last 90 days of ticks (daily summary)
    const since = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000);
    const ticks = await WebsiteTickModel
      .find({ websiteId, createdAt: { $gte: since } })
      .sort({ createdAt: -1 })
      .limit(5000)
      .lean() as any[];

    // Daily uptime buckets
    const dailyMap = new Map<string, { good: number; bad: number }>();
    for (const tick of ticks) {
      const day = new Date(tick.createdAt).toISOString().slice(0, 10);
      const entry = dailyMap.get(day) ?? { good: 0, bad: 0 };
      if (tick.status === "Good") entry.good++;
      else entry.bad++;
      dailyMap.set(day, entry);
    }

    const dailyUptime = Array.from(dailyMap.entries())
      .map(([date, { good, bad }]) => ({
        date,
        uptime: good + bad > 0 ? Number(((good / (good + bad)) * 100).toFixed(2)) : 100,
        checks: good + bad,
      }))
      .sort((a, b) => a.date.localeCompare(b.date));

    // Current status
    const latestTick = ticks[0] ?? null;
    const currentStatus = latestTick ? latestTick.status : "Unknown";

    // Overall uptime
    const totalGood = ticks.filter((t: any) => t.status === "Good").length;
    const overallUptime = ticks.length > 0 ? Number(((totalGood / ticks.length) * 100).toFixed(3)) : 100;

    // Set cache headers for CDN
    res.set("Cache-Control", "public, max-age=60, s-maxage=60");

    res.json({
      ok: true,
      url: website.url,
      currentStatus,
      overallUptime,
      totalChecks: ticks.length,
      lastCheckedAt: latestTick?.createdAt ?? null,
      dailyUptime,
    });
  } catch (err) {
    console.error("[StatusPage] error:", err);
    res.status(500).json({ ok: false, error: "internal" });
  }
};

export default StatusPageController;
