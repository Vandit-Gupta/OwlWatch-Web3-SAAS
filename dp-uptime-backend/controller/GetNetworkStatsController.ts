/**
 * GET /api/v1/network-stats
 * 
 * PUBLIC endpoint — Returns overall network health metrics:
 * - Total websites monitored
 * - Total validators (online/offline)
 * - Total checks performed
 * - Network uptime average
 * - Checks in last 24h
 * - Validator geographic distribution
 */
import { RequestHandler } from "express";
import mongoose from "mongoose";

const GetNetworkStatsController: RequestHandler = async (_req, res) => {
  try {
    const WebsiteModel = mongoose.connection.models.Website;
    const ValidatorModel = mongoose.connection.models.Validator;
    const WebsiteTickModel = mongoose.connection.models.WebsiteTick;

    if (!WebsiteModel || !ValidatorModel || !WebsiteTickModel) {
      res.status(500).json({ ok: false, error: "server misconfiguration" });
      return;
    }

    const [
      totalWebsites,
      activeWebsites,
      totalValidators,
      onlineValidators,
      totalChecks,
      checks24h,
    ] = await Promise.all([
      WebsiteModel.countDocuments(),
      WebsiteModel.countDocuments({ disabled: false }),
      ValidatorModel.countDocuments(),
      ValidatorModel.countDocuments({ isOnline: true }),
      WebsiteTickModel.countDocuments(),
      WebsiteTickModel.countDocuments({
        createdAt: { $gte: new Date(Date.now() - 24 * 60 * 60 * 1000) },
      }),
    ]);

    // Recent uptime (last 24h)
    const recentTicks = await WebsiteTickModel
      .find({ createdAt: { $gte: new Date(Date.now() - 24 * 60 * 60 * 1000) } })
      .select("status")
      .lean() as any[];

    const goodCount = recentTicks.filter((t: any) => t.status === "Good").length;
    const networkUptime24h = recentTicks.length > 0
      ? Number(((goodCount / recentTicks.length) * 100).toFixed(2))
      : 100;

    // Validator locations (top 10)
    const validators = await ValidatorModel.find({}).select("location isOnline").lean() as any[];
    const locationMap = new Map<string, number>();
    for (const v of validators) {
      const loc = v.location || "Unknown";
      locationMap.set(loc, (locationMap.get(loc) || 0) + 1);
    }
    const regions = Array.from(locationMap.entries())
      .map(([region, count]) => ({ region, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 10);

    // Cache for 30 seconds
    res.set("Cache-Control", "public, max-age=30, s-maxage=30");

    res.json({
      ok: true,
      stats: {
        totalWebsites,
        activeWebsites,
        totalValidators,
        onlineValidators,
        totalChecks,
        checks24h,
        networkUptime24h,
        regions,
      },
    });
  } catch (err) {
    console.error("[GetNetworkStats] error:", err);
    res.status(500).json({ ok: false, error: "internal" });
  }
};

export default GetNetworkStatsController;
