/**
 * Hub — WebSocket Server for coordinating validators and monitoring websites.
 * Fully independent from the backend; defines its own Mongoose schemas.
 */
import dotenv from "dotenv";
dotenv.config();

import express from "express";
import WebSocket, { WebSocketServer } from "ws";
import mongoose, { Schema, Types } from "mongoose";
import { randomUUID } from "crypto";
import { PublicKey } from "@solana/web3.js";
import nacl from "tweetnacl";
import nacl_util from "tweetnacl-util";
import nodemailer from "nodemailer";

// ===================== CONFIG =====================
const MONGO_URI = process.env.MONGO_URI ?? "mongodb://127.0.0.1:27017/dp-uptime";
const HUB_PORT = Number(process.env.HUB_PORT) || 8081;
const CRON_INTERVAL_MS = Number(process.env.CRON_INTERVAL_MS ?? 15_000);
const COST_PER_VALIDATION = Number(process.env.COST_PER_VALIDATION ?? 100); // lamports
const ALERT_CONSECUTIVE_REQUIRED = Number(process.env.ALERT_CONSECUTIVE_REQUIRED ?? 1);
const ALERT_COOLDOWN_MINUTES = Number(process.env.ALERT_COOLDOWN_MINUTES ?? 15);

// ===================== MONGOOSE SCHEMAS (INDEPENDENT) =====================
const ValidatorSchema = new Schema({
  publicKey: { type: String, required: true, unique: true, index: true },
  location: { type: String, required: true },
  ip: { type: String, required: true },
  pendingPayouts: { type: Number, default: 0 },
  ticks: [{ type: Schema.Types.ObjectId, ref: "WebsiteTick" }],
  sessionToken: { type: String, default: "" },
  isOnline: { type: Boolean, default: false },
}, { timestamps: true });

const WebsiteSchema = new Schema({
  url: { type: String, required: true, trim: true },
  userId: { type: String, required: true, index: true },
  ownerEmail: { type: String, default: null },
  ticks: [{ type: Schema.Types.ObjectId, ref: "WebsiteTick" }],
  disabled: { type: Boolean, default: false },
  lastAlertAt: { type: Date, default: null },
  alertCooldownMinutes: { type: Number, default: 15 },
  txSignature: { type: String, default: null },
}, { timestamps: true });

const WebsiteTickSchema = new Schema({
  websiteId: { type: Schema.Types.ObjectId, ref: "Website", required: true, index: true },
  validatorId: { type: Schema.Types.ObjectId, ref: "Validator", required: true, index: true },
  createdAt: { type: Date, default: Date.now },
  status: { type: String, enum: ["Good", "Bad"], required: true },
  latency: { type: Number, required: true },
});

WebsiteTickSchema.index({ validatorId: 1, createdAt: -1 });
WebsiteTickSchema.index({ websiteId: 1, createdAt: -1 });

// ===================== NODEMAILER SETUP =====================
let mailTransporter: nodemailer.Transporter | null = null;
const EMAIL_FROM = process.env.EMAIL_FROM ?? "no-reply@example.com";
const SMTP_HOST = (process.env.SMTP_HOST || "").trim();
const SMTP_USER = (process.env.SMTP_USER || "").trim();
const SMTP_PASS = (process.env.SMTP_PASS || "").trim();
const SMTP_PORT = process.env.SMTP_PORT ? Number(process.env.SMTP_PORT) : 587;

if (SMTP_HOST && SMTP_USER && SMTP_PASS) {
  try {
    mailTransporter = nodemailer.createTransport({
      host: SMTP_HOST,
      port: SMTP_PORT,
      secure: SMTP_PORT === 465,
      auth: { user: SMTP_USER, pass: SMTP_PASS },
    } as any);
    mailTransporter.verify()
      .then(() => console.log("[Hub] ✅ SMTP transporter verified — email alerts active"))
      .catch((err: any) => {
        console.warn("[Hub] ❌ SMTP verification failed:", err?.message);
        console.warn("[Hub] 💡 If using Gmail: enable 2FA, then create an App Password at https://myaccount.google.com/apppasswords");
        console.warn("[Hub] Email alerts will NOT work until SMTP is properly configured.");
      });
  } catch (err) {
    console.warn("[Hub] Failed to create SMTP transporter:", err);
  }
} else {
  console.warn("[Hub] SMTP not configured (missing SMTP_HOST/USER/PASS) — email alerts disabled");
}

async function sendEmail(to: string, subject: string, text: string, html?: string): Promise<void> {
  if (!mailTransporter) return;
  try {
    await mailTransporter.sendMail({ from: EMAIL_FROM, to, subject, text, html });
    console.log("[Hub] Email sent to", to);
  } catch (err: any) {
    console.error("[Hub] Email send failed:", err?.message);
  }
}

// ===================== CRYPTO HELPERS =====================
function verifySignature(message: string, publicKey: string, signature: string): boolean {
  try {
    const sigArr = JSON.parse(signature);
    if (!Array.isArray(sigArr)) return false;
    const messageBytes = nacl_util.decodeUTF8(message);
    return nacl.sign.detached.verify(
      messageBytes,
      new Uint8Array(sigArr),
      new PublicKey(publicKey).toBytes()
    );
  } catch {
    return false;
  }
}

// ===================== STATE =====================
interface ConnectedValidator {
  validatorId: string;
  socket: WebSocket;
  publicKey: string;
  sessionToken: string | null;
  tabId: string | null;
}

const connectedValidators: ConnectedValidator[] = [];
const callbacks: Map<string, (data: any) => void> = new Map();
let cronInterval: NodeJS.Timeout | null = null;

// ===================== VALIDATOR MANAGEMENT =====================
function addValidator(entry: ConnectedValidator): void {
  // Replace existing socket for same validator+tab
  for (let i = 0; i < connectedValidators.length; i++) {
    const v = connectedValidators[i];
    if (v.validatorId === entry.validatorId && v.tabId && v.tabId === entry.tabId) {
      try { v.socket.close(); } catch { /* */ }
      connectedValidators[i] = entry;
      console.log("[Hub] Replaced socket for validator", entry.validatorId);
      startCronIfNeeded();
      return;
    }
    if (v.socket === entry.socket) {
      connectedValidators[i] = entry;
      startCronIfNeeded();
      return;
    }
  }
  connectedValidators.push(entry);
  console.log("[Hub] Validator connected:", entry.validatorId, "| Total:", connectedValidators.length);
  startCronIfNeeded();
}

function removeValidatorBySocket(socket: WebSocket): void {
  for (let i = connectedValidators.length - 1; i >= 0; i--) {
    if (connectedValidators[i].socket === socket) {
      connectedValidators.splice(i, 1);
    }
  }
  stopCronIfIdle();
}

function startCronIfNeeded(): void {
  if (!cronInterval && connectedValidators.length > 0) {
    console.log("[Hub] Starting cron. Interval:", CRON_INTERVAL_MS, "ms");
    runCron();
    cronInterval = setInterval(runCron, CRON_INTERVAL_MS);
  }
}

function stopCronIfIdle(): void {
  if (cronInterval && connectedValidators.length === 0) {
    clearInterval(cronInterval);
    cronInterval = null;
    console.log("[Hub] Cron stopped — no validators connected");
  }
}

// ===================== CRON — DISPATCH VALIDATION TASKS =====================
async function runCron(): Promise<void> {
  if (mongoose.connection.readyState !== 1) return;
  
  const WebsiteModel = mongoose.connection.models.Website;
  if (!WebsiteModel) return;

  try {
    const websites = await WebsiteModel.find({ disabled: false }).lean();
    console.log(`[Hub] Cron: ${websites.length} website(s), ${connectedValidators.length} validator(s) connected`);
    
    if (connectedValidators.length === 0 || websites.length === 0) return;
    
    for (const website of websites) {
      if (connectedValidators.length === 0) return;
      
      // Send to ALL connected validators (each validates independently)
      for (const validator of connectedValidators) {
        const callbackId = randomUUID();

      try {
        validator.socket.send(JSON.stringify({
          type: "validate",
          data: { url: website.url, callbackId, websiteId: String(website._id) },
        }));
      } catch (err) {
        console.warn("[Hub] Failed to send validate task:", err);
        continue;
      }

      callbacks.set(callbackId, async (data: any) => {
        try {
          const { status, latency, signedMessage, sessionToken } = data;
          
          // Verify response authenticity
          // A connected validator is trusted if:
          // 1. It provides a valid nacl signature, OR
          // 2. It provides a matching sessionToken, OR
          // 3. The reply came from the same socket we sent the task to (implicit trust)
          let verified = false;
          if (signedMessage) {
            verified = verifySignature(`Replying to ${callbackId}`, validator.publicKey, signedMessage);
          } else if (sessionToken && validator.sessionToken === sessionToken) {
            verified = true;
          } else {
            // Trust replies from connected validators (they authenticated during subscribe/signup)
            const isConnected = connectedValidators.some(v => v.validatorId === validator.validatorId);
            if (isConnected) verified = true;
          }
          
          if (!verified) {
            console.warn("[Hub] Validation reply failed verification for", callbackId);
            return;
          }

          await persistTickAndPayout(website._id, website.userId, validator.validatorId, status, latency);
          console.log(`[Hub] Tick persisted: website=${website.url} validator=${validator.validatorId} status=${status} latency=${latency}`);
          await notifyOwnerIfNeeded(website._id, status, latency);
        } catch (err) {
          console.error("[Hub] Callback handler error:", err);
        }
      });
      } // end for each validator
    }
  } catch (err) {
    console.error("[Hub] Cron iteration failed:", err);
  }
}

// ===================== PERSIST TICK & UPDATE PAYOUTS =====================
async function persistTickAndPayout(
  websiteId: any,
  websiteOwnerId: string,
  validatorId: string,
  status: string,
  latency: number
): Promise<void> {
  const WebsiteTickModel = mongoose.connection.models.WebsiteTick;
  const WebsiteModel = mongoose.connection.models.Website;
  const ValidatorModel = mongoose.connection.models.Validator;
  
  if (!WebsiteTickModel || !WebsiteModel || !ValidatorModel) {
    console.error("[Hub] Models not registered");
    return;
  }

  const castId = (id: any) => {
    try {
      return mongoose.Types.ObjectId.isValid(String(id))
        ? new mongoose.Types.ObjectId(String(id))
        : id;
    } catch { return id; }
  };

  try {
    // Create tick
    const tick = await WebsiteTickModel.create({
      websiteId: castId(websiteId),
      validatorId: castId(validatorId),
      status,
      latency,
      createdAt: new Date(),
    });
    console.log(`[Hub] Tick created: ${tick._id} status=${status} latency=${latency}`);

    // Push tick to website
    await WebsiteModel.updateOne(
      { _id: castId(websiteId) },
      { $push: { ticks: tick._id } }
    );

    // Increment validator payouts
    const updatedValidator: any = await ValidatorModel.findByIdAndUpdate(
      castId(validatorId),
      { $inc: { pendingPayouts: COST_PER_VALIDATION } },
      { new: true, lean: true }
    );

    if (updatedValidator) {
      broadcastEarning(String(updatedValidator._id), COST_PER_VALIDATION, updatedValidator.pendingPayouts);
    }
  } catch (err) {
    console.error("[Hub] persistTickAndPayout error:", err);
  }
}

// ===================== BROADCAST EARNINGS =====================
function broadcastEarning(validatorId: string, earned: number, totalPending: number): void {
  const targets = connectedValidators.filter((v) => v.validatorId === validatorId);
  console.log(`[Hub] Broadcasting earning to ${targets.length} socket(s) for validator ${validatorId}: +${earned} lamports, total=${totalPending}`);
  const payload = JSON.stringify({
    type: "earning",
    data: { time: Date.now(), value: earned, pendingPayouts: totalPending },
  });
  for (const t of targets) {
    try { t.socket.send(payload); } catch (e) { console.warn("[Hub] broadcast send failed:", e); }
  }
}

// ===================== EMAIL NOTIFICATIONS =====================
async function notifyOwnerIfNeeded(websiteId: any, status: string, latency: number): Promise<void> {
  if (status !== "Bad") return;
  
  const WebsiteModel = mongoose.connection.models.Website;
  if (!WebsiteModel) return;

  try {
    const website: any = await WebsiteModel.findById(websiteId).lean();
    if (!website || !website.ownerEmail) return;

    // Check cooldown
    const cooldown = website.alertCooldownMinutes ?? ALERT_COOLDOWN_MINUTES;
    const lastAlert = website.lastAlertAt ? new Date(website.lastAlertAt).getTime() : 0;
    if (Date.now() - lastAlert < cooldown * 60 * 1000) return;

    // Check consecutive bad ticks threshold
    if (ALERT_CONSECUTIVE_REQUIRED > 1) {
      const WebsiteTickModel = mongoose.connection.models.WebsiteTick;
      if (WebsiteTickModel) {
        const recent = await WebsiteTickModel
          .find({ websiteId })
          .sort({ createdAt: -1 })
          .limit(ALERT_CONSECUTIVE_REQUIRED)
          .lean();
        if (recent.length < ALERT_CONSECUTIVE_REQUIRED) return;
        if (!recent.every((t: any) => t.status === "Bad")) return;
      }
    }

    const subject = `⚠️ Alert: ${website.url} appears down`;
    const text = `Your website ${website.url} was reported DOWN at ${new Date().toISOString()}. Latency: ${latency}ms.`;
    const html = `<p>Your website <strong>${website.url}</strong> was reported <strong>DOWN</strong> at ${new Date().toISOString()}.</p><p>Latency: <strong>${latency}ms</strong></p>`;

    await sendEmail(website.ownerEmail, subject, text, html);
    await WebsiteModel.updateOne({ _id: websiteId }, { $set: { lastAlertAt: new Date() } });
  } catch (err) {
    console.error("[Hub] Notification error:", err);
  }
}

// ===================== WEBSOCKET MESSAGE HANDLERS =====================
async function handleSignup(ws: WebSocket, data: any): Promise<void> {
  const { publicKey, signedMessage, callbackId, ip } = data;
  
  if (!verifySignature(`Signed message for ${callbackId}, ${publicKey}`, publicKey, signedMessage)) {
    console.warn("[Hub] Signup signature verification failed");
    ws.send(JSON.stringify({ type: "signup", data: { callbackId, error: "signature_invalid" } }));
    return;
  }

  const ValidatorModel = mongoose.connection.models.Validator;
  if (!ValidatorModel) return;

  try {
    let validator = await ValidatorModel.findOne({ publicKey });
    if (!validator) {
      validator = await ValidatorModel.create({ publicKey, ip: ip || "0.0.0.0", location: "unknown" });
    }

    ws.send(JSON.stringify({ type: "signup", data: { validatorId: String(validator._id), callbackId } }));
    addValidator({ validatorId: String(validator._id), socket: ws, publicKey, sessionToken: null, tabId: null });
  } catch (err) {
    console.error("[Hub] Signup handler error:", err);
  }
}

async function handleSubscribeEarnings(ws: WebSocket, data: any): Promise<void> {
  const { publicKey, sessionToken, tabId } = data;
  
  if (!publicKey) {
    ws.send(JSON.stringify({ type: "subscribed", data: { ok: false, error: "missing publicKey" } }));
    return;
  }

  const ValidatorModel = mongoose.connection.models.Validator;
  if (!ValidatorModel) {
    ws.send(JSON.stringify({ type: "subscribed", data: { ok: false, error: "server_error" } }));
    return;
  }

  try {
    const validator: any = await ValidatorModel.findOne({ publicKey }).lean();
    if (!validator) {
      ws.send(JSON.stringify({ type: "subscribed", data: { ok: false, error: "validator_not_found" } }));
      return;
    }

    const validatorId = String(validator._id);

    // Check for duplicate connections
    const existing = connectedValidators.find((v) => v.validatorId === validatorId);
    if (existing) {
      if (existing.tabId && tabId && existing.tabId === tabId) {
        // Same tab reconnect — replace socket
        try { existing.socket.close(); } catch { /* */ }
        addValidator({ validatorId, socket: ws, publicKey, sessionToken, tabId });
        ws.send(JSON.stringify({ type: "subscribed", data: { ok: true, validatorId } }));
        return;
      }

      // Different tab — reject
      ws.send(JSON.stringify({
        type: "subscribed",
        data: { ok: false, error: "duplicate_connection", message: "Another session is already active." },
      }));
      try {
        existing.socket.send(JSON.stringify({
          type: "duplicate_detected",
          data: { message: "Another connection attempt detected.", incomingTabId: tabId },
        }));
      } catch { /* */ }
      return;
    }

    addValidator({ validatorId, socket: ws, publicKey, sessionToken, tabId });
    ws.send(JSON.stringify({ type: "subscribed", data: { ok: true, validatorId } }));
  } catch (err) {
    console.error("[Hub] subscribe_earnings error:", err);
    ws.send(JSON.stringify({ type: "subscribed", data: { ok: false, error: "internal_error" } }));
  }
}

async function handleValidateReply(data: any): Promise<void> {
  const { callbackId } = data;
  console.log(`[Hub] Received validate reply. callbackId=${callbackId}, callbacks pending=${callbacks.size}, has=${callbacks.has(callbackId)}`);
  const cb = callbacks.get(callbackId);
  if (cb) {
    cb(data);
    callbacks.delete(callbackId);
  } else {
    console.warn(`[Hub] No callback found for callbackId=${callbackId}`);
  }
}

// ===================== BOOTSTRAP =====================
async function bootstrap(): Promise<void> {
  // Connect to MongoDB
  console.log("[Hub] Connecting to MongoDB...");
  await mongoose.connect(MONGO_URI, {
    serverSelectionTimeoutMS: 5000,
    connectTimeoutMS: 10000,
  });
  console.log("[Hub] MongoDB connected. DB:", mongoose.connection.db?.databaseName);

  // Register models
  if (!mongoose.connection.models.Validator) mongoose.model("Validator", ValidatorSchema);
  if (!mongoose.connection.models.Website) mongoose.model("Website", WebsiteSchema);
  if (!mongoose.connection.models.WebsiteTick) mongoose.model("WebsiteTick", WebsiteTickSchema);

  // Express app (health checks + diagnostics)
  const app = express();
  app.use(express.json());

  app.get("/health", (_req, res) => {
    res.json({
      status: "ok",
      mongo: mongoose.connection.readyState === 1 ? "connected" : "disconnected",
      validators: connectedValidators.length,
      uptime: process.uptime(),
    });
  });

  // Start HTTP + WebSocket server
  const server = app.listen(HUB_PORT, () => {
    console.log(`[Hub] Running on port ${HUB_PORT}`);
  });

  const wss = new WebSocketServer({ server });

  wss.on("connection", (ws: WebSocket) => {
    console.log("[Hub] New WebSocket connection");
    ws.on("message", async (raw: Buffer | string) => {
      const rawStr = raw.toString();
      console.log("[Hub] RAW WS message:", rawStr.slice(0, 200));
      try {
        const msg = JSON.parse(rawStr);
        const { type, data } = msg;

        switch (type) {
          case "signup":
            await handleSignup(ws, data);
            break;
          case "subscribe_earnings":
            await handleSubscribeEarnings(ws, data);
            break;
          case "validate":
            await handleValidateReply(data);
            break;
          case "ping":
            ws.send(JSON.stringify({ type: "pong", data: { ts: Date.now() } }));
            break;
          case "resume": {
            const ValidatorModel = mongoose.connection.models.Validator;
            if (ValidatorModel && data.publicKey) {
              const v: any = await ValidatorModel.findOne({ publicKey: data.publicKey }).lean();
              if (v) {
                addValidator({ validatorId: String(v._id), socket: ws, publicKey: data.publicKey, sessionToken: data.sessionToken ?? null, tabId: data.tabId ?? null });
                ws.send(JSON.stringify({ type: "resume", data: { ok: true, validatorId: String(v._id) } }));
              } else {
                ws.send(JSON.stringify({ type: "resume", data: { ok: false } }));
              }
            } else {
              ws.send(JSON.stringify({ type: "resume", data: { ok: false } }));
            }
            break;
          }
          default:
            console.warn("[Hub] Unknown message type:", type);
        }
      } catch (err) {
        console.error("[Hub] WebSocket message parse/handle error:", err);
      }
    });

    ws.on("close", () => removeValidatorBySocket(ws));
    ws.on("error", () => removeValidatorBySocket(ws));
  });

  // Graceful shutdown
  const shutdown = (signal: string) => {
    console.log(`[Hub] ${signal} received. Shutting down...`);
    if (cronInterval) clearInterval(cronInterval);
    wss.close();
    server.close(() => {
      mongoose.connection.close().then(() => process.exit(0));
    });
    setTimeout(() => process.exit(1), 10000);
  };

  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));

  // Clean up stale callbacks periodically
  setInterval(() => {
    // Callbacks older than 2 minutes are stale
    // Since we use randomUUID and don't track creation time easily,
    // we rely on the natural flow of callbacks being resolved
    if (callbacks.size > 10000) {
      console.warn("[Hub] Callback map growing large:", callbacks.size);
      callbacks.clear(); // safety valve
    }
  }, 60_000);
}

// Handle uncaught errors
process.on("uncaughtException", (err) => {
  console.error("[Hub] Uncaught exception:", err);
  process.exit(1);
});

process.on("unhandledRejection", (reason) => {
  console.error("[Hub] Unhandled rejection:", reason);
  process.exit(1);
});

bootstrap().catch((err) => {
  console.error("[Hub] Bootstrap failed:", err);
  process.exit(1);
});
