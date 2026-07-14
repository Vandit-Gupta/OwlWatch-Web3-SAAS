/**
 * Validator Node — Connects to the Hub via WebSocket and performs website checks.
 * Fully independent — no imports from backend or hub packages.
 */
import dotenv from "dotenv";
dotenv.config();

import { randomUUID } from "crypto";
import { Keypair } from "@solana/web3.js";
import nacl from "tweetnacl";
import nacl_util from "tweetnacl-util";
import WebSocket from "ws";
import bs58 from "bs58";
import fetch from "node-fetch";

// ===================== CONFIG =====================
const WS_URL = process.env.WS_URL ?? "ws://localhost:8081";
const RECONNECT_BASE_MS = 2000;
const RECONNECT_MAX_MS = 60000;
const PING_INTERVAL_MS = 20000;

// ===================== KEY PARSING =====================
function parsePrivateKeyEnv(envVal?: string): Uint8Array {
  if (!envVal) throw new Error("PRIVATE_KEY env var is not set");
  const raw = envVal.trim().replace(/^["']|["']$/g, "");

  // JSON array
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) return normalizeKeyBytes(Uint8Array.from(parsed));
  } catch { /* not JSON */ }

  // Base58
  try {
    const buf = bs58.decode(raw);
    return normalizeKeyBytes(Uint8Array.from(buf));
  } catch { /* not base58 */ }

  // Base64
  try {
    if (/^[A-Za-z0-9+/=]+$/.test(raw) && raw.length % 4 === 0) {
      const buf = Buffer.from(raw, "base64");
      return normalizeKeyBytes(Uint8Array.from(buf));
    }
  } catch { /* not base64 */ }

  // Comma-separated
  try {
    const parts = raw.split(",").map((s) => s.trim());
    if (parts.every((p) => /^\d+$/.test(p))) {
      return normalizeKeyBytes(Uint8Array.from(parts.map(Number)));
    }
  } catch { /* not CSV */ }

  throw new Error("PRIVATE_KEY must be JSON array, base58, base64, or comma-separated bytes");
}

function normalizeKeyBytes(bytes: Uint8Array): Uint8Array {
  if (bytes.length === 64 || bytes.length === 32) return bytes;
  throw new Error(`Invalid key length: expected 32 or 64 bytes, got ${bytes.length}`);
}

function signMessage(message: string, keypair: Keypair): string {
  const messageBytes = nacl_util.decodeUTF8(message);
  const signature = nacl.sign.detached(messageBytes, keypair.secretKey);
  return JSON.stringify(Array.from(signature));
}

// ===================== VALIDATION LOGIC =====================
async function checkUrl(url: string, timeoutMs = 10000): Promise<{ ok: boolean; latency: number }> {
  const start = Date.now();
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const response = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);
    const latency = Date.now() - start;
    return { ok: response.status >= 200 && response.status < 400, latency };
  } catch {
    return { ok: false, latency: Date.now() - start };
  }
}

// ===================== MAIN =====================
async function main(): Promise<void> {
  const secretKeyBytes = parsePrivateKeyEnv(process.env.PRIVATE_KEY);
  const keypair = secretKeyBytes.length === 64
    ? Keypair.fromSecretKey(secretKeyBytes)
    : Keypair.fromSeed(secretKeyBytes);

  const publicKey = keypair.publicKey.toBase58();
  console.log("[Validator] Public key:", publicKey);

  let validatorId: string | null = null;
  let reconnectDelay = RECONNECT_BASE_MS;
  let pingInterval: NodeJS.Timeout | null = null;

  function connect(): void {
    console.log("[Validator] Connecting to", WS_URL);
    const ws = new WebSocket(WS_URL);

    ws.on("open", () => {
      console.log("[Validator] Connected");
      reconnectDelay = RECONNECT_BASE_MS;

      // Register with Hub
      const callbackId = randomUUID();
      const signedMsg = signMessage(`Signed message for ${callbackId}, ${publicKey}`, keypair);

      ws.send(JSON.stringify({
        type: "signup",
        data: { callbackId, ip: "0.0.0.0", publicKey, signedMessage: signedMsg },
      }));

      // Start ping keepalive
      pingInterval = setInterval(() => {
        try {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: "ping", data: { ts: Date.now() } }));
          }
        } catch { /* */ }
      }, PING_INTERVAL_MS);
    });

    ws.on("message", async (raw) => {
      try {
        const msg = JSON.parse(raw.toString());
        const { type, data } = msg;

        if (type === "signup") {
          validatorId = data.validatorId;
          console.log("[Validator] Registered with ID:", validatorId);
        } else if (type === "validate") {
          const { url, callbackId, websiteId } = data;
          console.log(`[Validator] Checking ${url} (callbackId=${callbackId})`);

          const result = await checkUrl(url);
          const signature = signMessage(`Replying to ${callbackId}`, keypair);

          ws.send(JSON.stringify({
            type: "validate",
            data: {
              callbackId,
              status: result.ok ? "Good" : "Bad",
              latency: result.latency,
              websiteId,
              validatorId,
              signedMessage: signature,
            },
          }));

          console.log(`[Validator] ${url} -> ${result.ok ? "Good" : "Bad"} (${result.latency}ms)`);
        } else if (type === "pong") {
          // Keepalive acknowledged
        }
      } catch (err) {
        console.error("[Validator] Message handler error:", err);
      }
    });

    ws.on("close", () => {
      console.log("[Validator] Disconnected. Reconnecting in", reconnectDelay, "ms");
      if (pingInterval) { clearInterval(pingInterval); pingInterval = null; }
      setTimeout(connect, reconnectDelay);
      reconnectDelay = Math.min(reconnectDelay * 1.5, RECONNECT_MAX_MS);
    });

    ws.on("error", (err) => {
      console.error("[Validator] WebSocket error:", err.message);
    });
  }

  connect();
}

main().catch((err) => {
  console.error("[Validator] Fatal error:", err);
  process.exit(1);
});
