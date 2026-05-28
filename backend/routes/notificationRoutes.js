import express from "express";
import { protect } from "../middleware/authMiddleware.js";
import {
  getNotifications,
  markOneAsRead,
  markAllAsRead,
  deleteNotification,
} from "../controllers/notificationController.js";

const router = express.Router();

router.use(protect);

/**
 * @route   GET /api/v1/notifications
 * @desc    Get paginated notifications + unread count
 * @access  Private
 * @query   page, limit, isRead (optional: 'true'|'false')
 */
router.get("/", getNotifications);

/**
 * @route   PATCH /api/v1/notifications/read-all
 * @desc    Mark ALL notifications as read
 * @access  Private
 *
 * NOTE: This route MUST be defined before /:notificationId to avoid
 * "read-all" being treated as an ObjectId parameter.
 */
router.patch("/read-all", markAllAsRead);

/**
 * @route   PATCH  /api/v1/notifications/:notificationId/read
 * @desc    Mark a single notification as read
 * @access  Private
 */
router.patch("/:notificationId/read", markOneAsRead);

/**
 * @route   DELETE /api/v1/notifications/:notificationId
 * @desc    Delete a single notification
 * @access  Private
 */
router.delete("/:notificationId", deleteNotification);

export default router;
