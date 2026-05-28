import express from "express";
import { protect } from "../middleware/authMiddleware.js";
import { getConversation, getInbox } from "../controllers/messageController.js";

const router = express.Router();

// All message routes require authentication
router.use(protect);

/**
 * @route   GET /api/v1/messages
 * @desc    Get the inbox — list of all conversations with latest message + unread count
 * @access  Private
 */
router.get("/", getInbox);

/**
 * @route   GET /api/v1/messages/:peerId
 * @desc    Get full chronological message thread with a specific user.
 *          Also marks all incoming messages from that peer as read (seen receipt).
 * @access  Private
 *
 * NOTE: Sending a new message is handled over WebSocket (send_message event),
 * not via REST, to eliminate the round-trip latency penalty for real-time chat.
 */
router.get("/:peerId", getConversation);

export default router;
