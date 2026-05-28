import express from "express";
import { protect } from "../middleware/authMiddleware.js";
import {
  sendRequest,
  acceptRequest,
  rejectRequest,
  removeConnection,
  getConnections,
  getPYMK,
  getPendingRequests,
} from "../controllers/connectionController.js";

const router = express.Router();

// All connection routes require authentication
router.use(protect);

/**
 * @route   GET  /api/v1/connections          — 1st-degree connections list
 */
router.route("/").get(getConnections);

/**
 * @route   GET  /api/v1/connections/pymk     — 2nd-degree PYMK suggestions
 */
router.route("/pymk").get(getPYMK);

/**
 * @route   GET  /api/v1/connections/pending  — Incoming pending requests
 */
router.route("/pending").get(getPendingRequests);

/**
 * @route   POST /api/v1/connections/request/:receiverId  — Send a request
 */
router.route("/request/:receiverId").post(sendRequest);

/**
 * @route   PUT  /api/v1/connections/accept/:requestId   — Accept a request
 * @route   PUT  /api/v1/connections/reject/:requestId   — Reject a request
 */
router.route("/accept/:requestId").put(acceptRequest);
router.route("/reject/:requestId").put(rejectRequest);

/**
 * @route   DELETE /api/v1/connections/:connectionUserId — Remove a connection
 */
router.route("/:connectionUserId").delete(removeConnection);

export default router;
