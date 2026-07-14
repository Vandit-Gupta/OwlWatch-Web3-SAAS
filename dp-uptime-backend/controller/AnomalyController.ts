/**
 * GET /api/v1/anomalies?websiteId=xxx&hours=24
 *
 * Anomaly detection on latency.
 * Computes mean + standard deviation of latency in the time window.
 * Flags any tick where latency > mean + 2*stddev as an anomaly.
 */
import { RequestHandler } from "express";
import mongoose from "mongoose";

const AnomalyController: RequestHandler = async (req, res) => {
  try {
    const userId = (req as any).userId;
    if (!userId) {
      res.status(401).json({ ok: false, error: "Unauthorized" });
      return;
    }

    const websiteId = String(req.query.websiteId ?? "").trim();
    if (!websiteId || !mongoose.Types.ObjectId.isValid(websiteId)) {
      res.status(400).json({ ok: false, error: "invalid websiteId" });
      return;
    }

    const hours = parseInt(req.query.hours as string, 10);
    if (isNaN(hours) || hours <= 0 || hours > 720) {
      res.status(400).json({ ok: false, error: "invalid hours (must be between 1 and 720)" });
      return;
    }

    const WebsiteModel = mongoose.connection.models.Website;
    const WebsiteTickModel = mongoose.connection.models.WebsiteTick;
    if (!WebsiteModel || !WebsiteTickModel) {
      res.status(500).json({ ok: false, error: "server misconfiguration" });
      return;
    }

    // Verify ownership
    const website: any = await WebsiteModel.findById(websiteId).lean();
    if (!website || website.userId !== userId) {
      res.status(404).json({ ok: false, error: "website not found" });
      return;
    }

    // Fetch ticks in the time window
    const since = new Date(Date.now() - hours * 60 * 60 * 1000);
    const ticks = await WebsiteTickModel
      .find({ websiteId, createdAt: { $gte: since } })
      .sort({ createdAt: -1 })
      .lean() as any[];

    const totalChecks = ticks.length;
    if (totalChecks === 0) {
      res.json({
        ok: true,
        baseline: { mean: 0, stddev: 0, threshold: 0 },
        anomalies: [],
        anomalyCount: 0,
        totalChecks: 0,
      });
      return;
    }

    // Compute mean
    const latencies = ticks.map((t: any) => t.latency);
    const mean = latencies.reduce((sum, l) => sum + l, 0) / latencies.length;

    // Compute standard deviation
    const variance = latencies.reduce((sum, l) => sum + Math.pow(l - mean, 2), 0) / latencies.length;
    const stddev = Math.sqrt(variance);

    // Threshold: mean + 2 * stddev
    const threshold = mean + 2 * stddev;

    // Find anomalies
    const anomalies = ticks
      .filter((t: any) => t.latency > threshold)
      .map((t: any) => ({
        timestamp: t.createdAt?.toISOString?.() ?? new Date(t.createdAt).toISOString(),
        latency: t.latency,
        deviation: Number(((t.latency - mean) / stddev).toFixed(1)),
      }));

    res.json({
      ok: true,
      baseline: {
        mean: Math.round(mean),
        stddev: Math.round(stddev),
        threshold: Math.round(threshold),
      },
      anomalies,
      anomalyCount: anomalies.length,
      totalChecks,
    });
  } catch (err) {
    console.error("[Anomaly] error:", err);
    res.status(500).json({ ok: false, error: "internal" });
  }
};

export default AnomalyController;
