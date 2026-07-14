/**
 * GET /api/v1/sse/status?websiteId=xxx&token=xxx
 *
 * Server-Sent Events endpoint for real-time website status streaming.
 * Uses MongoDB Change Streams to watch WebsiteTick inserts for the given websiteId.
 * Supports auth via Authorization header OR query param `token` fallback (for EventSource clients).
 */
import { RequestHandler } from "express";
import mongoose from "mongoose";
import jwt from "jsonwebtoken";

const JWT_PUBLIC_KEY = process.env.JWT_PUBLIC_KEY || "";

const SSEController: RequestHandler = async (req, res) => {
  try {
    // Auth: Bearer header or query param token fallback
    let authenticated = false;
    const authHeader = req.headers["authorization"];
    const queryToken = req.query.token as string | undefined;
    const token = authHeader?.startsWith("Bearer ") ? authHeader.split(" ")[1] : queryToken;

    if (token && JWT_PUBLIC_KEY) {
      try {
        const decoded = jwt.verify(token, JWT_PUBLIC_KEY, { algorithms: ["RS256"] }) as jwt.JwtPayload;
        if (decoded?.sub) authenticated = true;
      } catch {
        // token invalid — fall through
      }
    }

    if (!authenticated) {
      res.status(401).json({ ok: false, error: "Unauthorized" });
      return;
    }

    const websiteId = String(req.query.websiteId ?? "").trim();
    if (!websiteId || !mongoose.Types.ObjectId.isValid(websiteId)) {
      res.status(400).json({ ok: false, error: "invalid websiteId" });
      return;
    }

    const WebsiteTickModel = mongoose.connection.models.WebsiteTick;
    if (!WebsiteTickModel) {
      res.status(500).json({ ok: false, error: "server misconfiguration" });
      return;
    }

    // SSE headers
    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    res.flushHeaders();

    // Send initial comment to establish connection
    res.write(":connected\n\n");

    // Heartbeat every 30 seconds
    const heartbeatInterval = setInterval(() => {
      res.write(":heartbeat\n\n");
    }, 30_000);

    // MongoDB Change Stream watching for inserts matching this websiteId
    const pipeline = [
      {
        $match: {
          operationType: "insert",
          "fullDocument.websiteId": new mongoose.Types.ObjectId(websiteId),
        },
      },
    ];

    const changeStream = WebsiteTickModel.watch(pipeline, { fullDocument: "updateLookup" });

    changeStream.on("change", (change: any) => {
      const doc = change.fullDocument;
      if (!doc) return;

      const payload = JSON.stringify({
        status: doc.status,
        latency: doc.latency,
        timestamp: doc.createdAt?.toISOString?.() ?? new Date().toISOString(),
      });

      res.write(`data: ${payload}\n\n`);
    });

    changeStream.on("error", (err) => {
      console.error("[SSE] Change stream error:", err);
      cleanup();
    });

    // Cleanup on disconnect
    const cleanup = () => {
      clearInterval(heartbeatInterval);
      changeStream.close().catch(() => {});
      res.end();
    };

    req.on("close", cleanup);
    req.on("error", cleanup);
  } catch (err) {
    console.error("[SSE] error:", err);
    if (!res.headersSent) {
      res.status(500).json({ ok: false, error: "internal" });
    }
  }
};

export default SSEController;
