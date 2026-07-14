/**
 * GET /api/v1/compare?ids=id1,id2,id3
 *
 * Compare uptime between multiple websites.
 * Returns side-by-side uptime and latency comparison for the given website IDs.
 * Auth required — only compares websites owned by the authenticated user.
 */
import { RequestHandler } from "express";
import mongoose from "mongoose";

const CompareController: RequestHandler = async (req, res) => {
  try {
    const userId = (req as any).userId;
    if (!userId) {
      res.status(401).json({ ok: false, error: "Unauthorized" });
      return;
    }

    const idsParam = String(req.query.ids ?? "").trim();
    if (!idsParam) {
      res.status(400).json({ ok: false, error: "ids parameter is required" });
      return;
    }

    const ids = idsParam.split(",").map((id) => id.trim()).filter(Boolean);
    if (ids.length === 0 || ids.length > 10) {
      res.status(400).json({ ok: false, error: "provide between 1 and 10 website ids" });
      return;
    }

    // Validate all IDs
    for (const id of ids) {
      if (!mongoose.Types.ObjectId.isValid(id)) {
        res.status(400).json({ ok: false, error: `invalid id: ${id}` });
        return;
      }
    }

    const WebsiteModel = mongoose.connection.models.Website;
    const WebsiteTickModel = mongoose.connection.models.WebsiteTick;
    if (!WebsiteModel || !WebsiteTickModel) {
      res.status(500).json({ ok: false, error: "server misconfiguration" });
      return;
    }

    // Fetch all websites (only those owned by the user)
    const websites = await WebsiteModel
      .find({ _id: { $in: ids }, userId })
      .lean() as any[];

    if (websites.length === 0) {
      res.status(404).json({ ok: false, error: "no websites found" });
      return;
    }

    // 24 hour window
    const twentyFourHoursAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);

    // Build comparison data for each website
    const comparison = await Promise.all(
      websites.map(async (website: any) => {
        const ticks = await WebsiteTickModel
          .find({ websiteId: String(website._id), createdAt: { $gte: twentyFourHoursAgo } })
          .lean() as any[];

        const totalChecks = ticks.length;
        const goodChecks = ticks.filter((t: any) => t.status === "Good").length;
        const uptime24h = totalChecks > 0
          ? Number(((goodChecks / totalChecks) * 100).toFixed(1))
          : 100;

        const avgLatency = totalChecks > 0
          ? Math.round(ticks.reduce((sum: number, t: any) => sum + t.latency, 0) / totalChecks)
          : 0;

        return {
          id: String(website._id),
          url: website.url,
          uptime24h,
          avgLatency,
          totalChecks,
        };
      })
    );

    res.json({ ok: true, comparison });
  } catch (err) {
    console.error("[Compare] error:", err);
    res.status(500).json({ ok: false, error: "internal" });
  }
};

export default CompareController;
