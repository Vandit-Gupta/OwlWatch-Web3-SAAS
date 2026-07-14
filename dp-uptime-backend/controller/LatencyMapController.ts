/**
 * GET /api/v1/latency-map?websiteId=xxx
 *
 * Geo-distributed latency data.
 * Groups ticks by validator location and returns average latency per region.
 */
import { RequestHandler } from "express";
import mongoose from "mongoose";

const LatencyMapController: RequestHandler = async (req, res) => {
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

    const WebsiteModel = mongoose.connection.models.Website;
    const WebsiteTickModel = mongoose.connection.models.WebsiteTick;
    const ValidatorModel = mongoose.connection.models.Validator;
    if (!WebsiteModel || !WebsiteTickModel || !ValidatorModel) {
      res.status(500).json({ ok: false, error: "server misconfiguration" });
      return;
    }

    // Verify ownership
    const website: any = await WebsiteModel.findById(websiteId).lean();
    if (!website || website.userId !== userId) {
      res.status(404).json({ ok: false, error: "website not found" });
      return;
    }

    // Aggregate ticks grouped by validatorId, then resolve locations
    const ticks = await WebsiteTickModel
      .find({ websiteId })
      .lean() as any[];

    if (ticks.length === 0) {
      res.json({ ok: true, regions: [] });
      return;
    }

    // Group ticks by validatorId
    const validatorMap = new Map<string, { latencies: number[]; good: number; total: number }>();
    for (const tick of ticks) {
      const vId = String(tick.validatorId);
      const entry = validatorMap.get(vId) ?? { latencies: [], good: 0, total: 0 };
      entry.latencies.push(tick.latency);
      entry.total++;
      if (tick.status === "Good") entry.good++;
      validatorMap.set(vId, entry);
    }

    // Fetch validator locations
    const validatorIds = Array.from(validatorMap.keys());
    const validators = await ValidatorModel
      .find({ _id: { $in: validatorIds.map((id) => new mongoose.Types.ObjectId(id)) } })
      .select("location")
      .lean() as any[];

    const validatorLocationMap = new Map<string, string>();
    for (const v of validators) {
      validatorLocationMap.set(String(v._id), v.location);
    }

    // Group by location
    const locationMap = new Map<string, { latencies: number[]; good: number; total: number }>();
    for (const [vId, data] of validatorMap.entries()) {
      const location = validatorLocationMap.get(vId) ?? "Unknown";
      const entry = locationMap.get(location) ?? { latencies: [], good: 0, total: 0 };
      entry.latencies.push(...data.latencies);
      entry.good += data.good;
      entry.total += data.total;
      locationMap.set(location, entry);
    }

    // Build response
    const regions = Array.from(locationMap.entries()).map(([location, data]) => {
      const avgLatency = Math.round(
        data.latencies.reduce((sum, l) => sum + l, 0) / data.latencies.length
      );
      const uptime = Number(((data.good / data.total) * 100).toFixed(1));
      return { location, avgLatency, checks: data.total, uptime };
    });

    // Sort by checks descending
    regions.sort((a, b) => b.checks - a.checks);

    res.json({ ok: true, regions });
  } catch (err) {
    console.error("[LatencyMap] error:", err);
    res.status(500).json({ ok: false, error: "internal" });
  }
};

export default LatencyMapController;
