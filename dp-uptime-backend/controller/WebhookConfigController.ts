/**
 * Webhook Configuration — Users can add Discord/Slack webhook URLs 
 * that receive notifications when their websites go down.
 * 
 * POST /api/v1/webhooks — Create/update webhook for a website
 * GET  /api/v1/webhooks?websiteId=xxx — Get webhook config
 * DELETE /api/v1/webhooks/:id — Remove webhook
 */
import { RequestHandler } from "express";
import mongoose, { Schema, Document } from "mongoose";

// ---- Webhook Model (auto-registered) ----
interface IWebhook extends Document {
  websiteId: string;
  userId: string;
  url: string;
  type: "discord" | "slack" | "custom";
  enabled: boolean;
  lastTriggeredAt?: Date | null;
  failCount: number;
}

const WebhookSchema = new Schema<IWebhook>({
  websiteId: { type: String, required: true, index: true },
  userId: { type: String, required: true, index: true },
  url: { type: String, required: true },
  type: { type: String, enum: ["discord", "slack", "custom"], default: "custom" },
  enabled: { type: Boolean, default: true },
  lastTriggeredAt: { type: Date, default: null },
  failCount: { type: Number, default: 0 },
}, { timestamps: true });

function getWebhookModel() {
  return mongoose.models.Webhook ?? mongoose.model<IWebhook>("Webhook", WebhookSchema);
}

type AuthReq = Express.Request & { userId?: string };

// ---- Create/Update ----
export const CreateWebhookController: RequestHandler = async (req: any, res) => {
  try {
    const userId = req.userId;
    if (!userId) { res.status(401).json({ ok: false, error: "unauthorized" }); return; }

    const { websiteId, url, type } = req.body ?? {};
    if (!websiteId || !url) {
      res.status(400).json({ ok: false, error: "websiteId and url are required" });
      return;
    }

    // Validate URL
    try { new URL(url); } catch {
      res.status(400).json({ ok: false, error: "invalid webhook URL" });
      return;
    }

    const Webhook = getWebhookModel();

    // Upsert: one webhook per user+website
    const webhook = await Webhook.findOneAndUpdate(
      { userId, websiteId },
      { $set: { url, type: type || "custom", enabled: true, failCount: 0 } },
      { upsert: true, new: true }
    );

    res.status(201).json({ ok: true, webhook });
  } catch (err) {
    console.error("[CreateWebhook] error:", err);
    res.status(500).json({ ok: false, error: "internal" });
  }
};

// ---- Get ----
export const GetWebhooksController: RequestHandler = async (req: any, res) => {
  try {
    const userId = req.userId;
    if (!userId) { res.status(401).json({ ok: false, error: "unauthorized" }); return; }

    const websiteId = String(req.query.websiteId ?? "").trim();
    const Webhook = getWebhookModel();

    const filter: any = { userId };
    if (websiteId) filter.websiteId = websiteId;

    const webhooks = await Webhook.find(filter).lean();
    res.json({ ok: true, webhooks });
  } catch (err) {
    console.error("[GetWebhooks] error:", err);
    res.status(500).json({ ok: false, error: "internal" });
  }
};

// ---- Delete ----
export const DeleteWebhookController: RequestHandler = async (req: any, res) => {
  try {
    const userId = req.userId;
    if (!userId) { res.status(401).json({ ok: false, error: "unauthorized" }); return; }

    const id = req.params.id;
    const Webhook = getWebhookModel();

    const result = await Webhook.findOneAndDelete({ _id: id, userId });
    if (!result) { res.status(404).json({ ok: false, error: "webhook not found" }); return; }

    res.json({ ok: true, message: "deleted" });
  } catch (err) {
    console.error("[DeleteWebhook] error:", err);
    res.status(500).json({ ok: false, error: "internal" });
  }
};

/**
 * Utility: Trigger webhooks for a website downtime event.
 * Called by the Hub when a "Bad" status is detected.
 * Can also be invoked via internal API.
 */
export async function triggerWebhooks(websiteId: string, websiteUrl: string, latency: number): Promise<void> {
  try {
    const Webhook = getWebhookModel();
    const hooks = await Webhook.find({ websiteId, enabled: true }).lean() as any[];

    for (const hook of hooks) {
      try {
        const payload = buildPayload(hook.type, websiteUrl, latency);
        const response = await fetch(hook.url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });

        if (response.ok) {
          await Webhook.updateOne({ _id: hook._id }, { $set: { lastTriggeredAt: new Date(), failCount: 0 } });
        } else {
          await Webhook.updateOne({ _id: hook._id }, { $inc: { failCount: 1 } });
          // Disable after 5 consecutive failures
          if ((hook.failCount || 0) >= 4) {
            await Webhook.updateOne({ _id: hook._id }, { $set: { enabled: false } });
          }
        }
      } catch (err) {
        await Webhook.updateOne({ _id: hook._id }, { $inc: { failCount: 1 } });
      }
    }
  } catch (err) {
    console.error("[triggerWebhooks] error:", err);
  }
}

function buildPayload(type: string, url: string, latency: number): any {
  const timestamp = new Date().toISOString();

  if (type === "discord") {
    return {
      embeds: [{
        title: "🔴 Website Down",
        description: `**${url}** is not responding.`,
        color: 0xff0000,
        fields: [
          { name: "Latency", value: `${latency}ms`, inline: true },
          { name: "Detected At", value: timestamp, inline: true },
        ],
        footer: { text: "Owlwatch Uptime Monitor" },
      }],
    };
  }

  if (type === "slack") {
    return {
      text: `🔴 *Website Down*: ${url}`,
      blocks: [
        { type: "section", text: { type: "mrkdwn", text: `🔴 *Website Down*\n*URL:* ${url}\n*Latency:* ${latency}ms\n*Time:* ${timestamp}` } },
      ],
    };
  }

  // Custom/generic
  return {
    event: "website_down",
    url,
    latency,
    timestamp,
    source: "owlwatch",
  };
}
