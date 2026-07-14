/**
 * GET /api/v1/incidents?websiteId=xxx&limit=50
 * 
 * Returns a list of downtime incidents for a website.
 * An "incident" is a contiguous block of "Bad" ticks with start/end times and duration.
 */
import { RequestHandler } from "express";
import mongoose from "mongoose";

type AuthenticatedRequest = Express.Request & { userId?: string };

const GetIncidentsController: RequestHandler = async (req, res) => {
  try {
    const websiteId = String(req.query.websiteId ?? "").trim();
    const limit = Math.min(Number(req.query.limit) || 50, 200);

    if (!websiteId) {
      res.status(400).json({ ok: false, error: "websiteId query param required" });
      return;
    }

    const WebsiteTickModel = mongoose.connection.models.WebsiteTick;
    if (!WebsiteTickModel) {
      res.status(500).json({ ok: false, error: "server misconfiguration" });
      return;
    }

    // Fetch recent ticks sorted by time (newest first)
    const ticks = await WebsiteTickModel
      .find({ websiteId })
      .sort({ createdAt: -1 })
      .limit(1000) // scan last 1000 ticks to build incidents
      .lean() as any[];

    // Reverse to chronological order for incident detection
    ticks.reverse();

    interface Incident {
      startedAt: string;
      endedAt: string | null;
      durationMs: number;
      badChecks: number;
      resolved: boolean;
    }

    const incidents: Incident[] = [];
    let currentIncident: { start: Date; end: Date; count: number } | null = null;

    for (const tick of ticks) {
      if (tick.status === "Bad") {
        if (!currentIncident) {
          currentIncident = { start: new Date(tick.createdAt), end: new Date(tick.createdAt), count: 1 };
        } else {
          currentIncident.end = new Date(tick.createdAt);
          currentIncident.count++;
        }
      } else {
        // "Good" tick — close any open incident
        if (currentIncident) {
          incidents.push({
            startedAt: currentIncident.start.toISOString(),
            endedAt: currentIncident.end.toISOString(),
            durationMs: currentIncident.end.getTime() - currentIncident.start.getTime(),
            badChecks: currentIncident.count,
            resolved: true,
          });
          currentIncident = null;
        }
      }
    }

    // If there's still an open incident (ongoing outage)
    if (currentIncident) {
      incidents.push({
        startedAt: currentIncident.start.toISOString(),
        endedAt: null,
        durationMs: Date.now() - currentIncident.start.getTime(),
        badChecks: currentIncident.count,
        resolved: false,
      });
    }

    // Return most recent incidents first, limited
    incidents.reverse();
    res.json({ ok: true, incidents: incidents.slice(0, limit) });
  } catch (err) {
    console.error("[GetIncidents] error:", err);
    res.status(500).json({ ok: false, error: "internal" });
  }
};

export default GetIncidentsController;
