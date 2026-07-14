/**
 * GET /api/v1/sla?websiteId=xxx&target=99.9
 *
 * SLA compliance calculator.
 * Returns whether the website meets the SLA target, actual uptime %,
 * allowed downtime remaining this month, and projected end-of-month status.
 * Calculated based on last 30 days of ticks.
 */
import { RequestHandler } from "express";
import mongoose from "mongoose";

const SLAController: RequestHandler = async (req, res) => {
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

    const target = parseFloat(req.query.target as string);
    if (isNaN(target) || target <= 0 || target > 100) {
      res.status(400).json({ ok: false, error: "invalid target (must be between 0 and 100)" });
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

    // Last 30 days of ticks
    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const ticks = await WebsiteTickModel
      .find({ websiteId, createdAt: { $gte: thirtyDaysAgo } })
      .lean() as any[];

    const totalChecks = ticks.length;
    if (totalChecks === 0) {
      res.json({
        ok: true,
        sla: {
          target,
          actual: 100,
          meetsSLA: true,
          allowedDowntimeMinutes: 0,
          usedDowntimeMinutes: 0,
          remainingDowntimeMinutes: 0,
          projectedMonthEnd: 100,
          status: "healthy",
        },
      });
      return;
    }

    const goodChecks = ticks.filter((t: any) => t.status === "Good").length;
    const badChecks = totalChecks - goodChecks;
    const actual = Number(((goodChecks / totalChecks) * 100).toFixed(3));

    // Calculate time-based downtime
    const totalMinutesInMonth = 30 * 24 * 60; // 43200 minutes
    const allowedDowntimeMinutes = Number((totalMinutesInMonth * (1 - target / 100)).toFixed(1));

    // Estimate used downtime: assume each check represents an interval
    // Average interval between checks
    const timeSpanMs = Date.now() - thirtyDaysAgo.getTime();
    const minutesPerCheck = timeSpanMs / (totalChecks * 60_000);
    const usedDowntimeMinutes = Number((badChecks * minutesPerCheck).toFixed(1));
    const remainingDowntimeMinutes = Math.max(0, Number((allowedDowntimeMinutes - usedDowntimeMinutes).toFixed(1)));

    // Project end-of-month status
    // Extrapolate current failure rate to full month
    const elapsedDays = timeSpanMs / (24 * 60 * 60 * 1000);
    const dailyFailureRate = badChecks / elapsedDays;
    const projectedBadChecks = dailyFailureRate * 30;
    const dailyCheckRate = totalChecks / elapsedDays;
    const projectedTotalChecks = dailyCheckRate * 30;
    const projectedMonthEnd = projectedTotalChecks > 0
      ? Number((((projectedTotalChecks - projectedBadChecks) / projectedTotalChecks) * 100).toFixed(2))
      : 100;

    const meetsSLA = actual >= target;

    // Status determination
    let status: string;
    if (meetsSLA && projectedMonthEnd >= target) {
      status = "healthy";
    } else if (meetsSLA && projectedMonthEnd < target) {
      status = "at_risk";
    } else if (!meetsSLA && remainingDowntimeMinutes > 0) {
      status = "at_risk";
    } else {
      status = "breached";
    }

    res.json({
      ok: true,
      sla: {
        target,
        actual,
        meetsSLA,
        allowedDowntimeMinutes,
        usedDowntimeMinutes,
        remainingDowntimeMinutes,
        projectedMonthEnd,
        status,
      },
    });
  } catch (err) {
    console.error("[SLA] error:", err);
    res.status(500).json({ ok: false, error: "internal" });
  }
};

export default SLAController;
