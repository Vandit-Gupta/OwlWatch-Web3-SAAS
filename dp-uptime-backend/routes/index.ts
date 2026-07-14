import express, { RequestHandler } from "express";
import { authMiddleware } from "../middleware/index.js";
import CreateWebsiteController from '../controller/CreateWebsiteController.js';
import GetAllWebsitesController from "../controller/GetAllWebsitesController.js";
import DeleteWebsiteController from "../controller/DeleteWebsiteController.js";
import GetWebsiteStatusController from "../controller/GetWebsiteStatusController.js";
import CreateValidatorController from "../controller/CreateValidatorController.js";
import GetValidatorController from "../controller/GetValidatorController.js";
import GetValidatorEarningsController from "../controller/GetValidatorEarningsController.js";
import WithdrawController from "../controller/WithdrawController.js";
import GetAllValidatorController from "../controller/GetAllValidatorController.js";
import { SubscribeController } from "../controller/SubscribeController.js";
import OnlineStatusController from "../controller/OnlineStatusController.js";
import OfflineStatusController from "../controller/OfflineStatusController.js";
import GetAllDbValidatorController from "../controller/GetAllDbValidatorController.js";
import GetAllDbWebsitesController from "../controller/GetAllDbWebsitesController.js";
import GetTopValidatorController from "../controller/GetTopValidatorController.js";
import GetIncidentsController from "../controller/GetIncidentsController.js";
import GetUptimeStatsController from "../controller/GetUptimeStatsController.js";
import StatusPageController from "../controller/StatusPageController.js";
import GetNetworkStatsController from "../controller/GetNetworkStatsController.js";
import { CreateWebhookController, GetWebhooksController, DeleteWebhookController } from "../controller/WebhookConfigController.js";
import SSEController from "../controller/SSEController.js";
import SLAController from "../controller/SLAController.js";
import LatencyMapController from "../controller/LatencyMapController.js";
import CompareController from "../controller/CompareController.js";
import AnomalyController from "../controller/AnomalyController.js";

const router = express.Router();

// ============ Public endpoints (no auth) ============
router.get("/status-page/:websiteId", StatusPageController);
router.get("/network-stats", GetNetworkStatsController);
router.get("/sse/status", SSEController);
router.get("/get-all-db-validator", GetAllDbValidatorController);
router.get("/get-all-db-websites", GetAllDbWebsitesController);
router.get("/get-top-validators", GetTopValidatorController);

// ============ Authenticated endpoints ============
// Websites
router.get("/get-all-websites", authMiddleware as RequestHandler, GetAllWebsitesController);
router.get("/get-website-status", authMiddleware as RequestHandler, GetWebsiteStatusController);
router.get("/uptime-stats", authMiddleware as RequestHandler, GetUptimeStatsController);
router.get("/incidents", authMiddleware as RequestHandler, GetIncidentsController);
router.get("/sla", authMiddleware as RequestHandler, SLAController);
router.get("/latency-map", authMiddleware as RequestHandler, LatencyMapController);
router.get("/compare", authMiddleware as RequestHandler, CompareController);
router.get("/anomalies", authMiddleware as RequestHandler, AnomalyController);
router.post("/create-website", authMiddleware as RequestHandler, CreateWebsiteController);
router.delete("/delete-website/:id", authMiddleware as RequestHandler, DeleteWebsiteController);

// Validators
router.get("/validator-earnings", authMiddleware as RequestHandler, GetValidatorEarningsController);
router.get("/validator", authMiddleware as RequestHandler, GetValidatorController);
router.get("/get-all-validator", authMiddleware as RequestHandler, GetAllValidatorController);
router.post("/create-validator", authMiddleware as RequestHandler, CreateValidatorController);
router.post("/withdraw", authMiddleware as RequestHandler, WithdrawController);
router.post("/change-to-online", authMiddleware as RequestHandler, OnlineStatusController);
router.post("/change-to-offline", authMiddleware as RequestHandler, OfflineStatusController);

// Webhooks
router.get("/webhooks", authMiddleware as RequestHandler, GetWebhooksController);
router.post("/webhooks", authMiddleware as RequestHandler, CreateWebhookController);
router.delete("/webhooks/:id", authMiddleware as RequestHandler, DeleteWebhookController);

// Newsletter
router.post("/subscribe", authMiddleware as RequestHandler, SubscribeController);

export default router;
