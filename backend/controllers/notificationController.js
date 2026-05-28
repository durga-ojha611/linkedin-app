import mongoose from "mongoose";
import Notification from "../models/Notification.js";
import {
  isValidObjectId,
  createError,
  paginationOptions,
} from "../utils/helpers.js";

// ─── GET NOTIFICATIONS ────────────────────────────────────────────────────────
/**
 * GET /api/v1/notifications
 *
 * Fetches paginated notifications for the authenticated user.
 * Returns the most recent notifications first.
 * Populates: userFrom (name + profile picture) for display.
 *
 * Notification separation by type is handled at CREATION time
 * (addComment → post owner notified; replyToComment → comment author notified).
 * Here we simply return all notifications with their `type` field for the
 * frontend to render appropriate messages per type:
 *   - 'like'                → "{userFrom} reacted to your post"
 *   - 'comment'             → "{userFrom} commented on your post" / "replied to your comment"
 *   - 'connection_request'  → "{userFrom} sent you a connection request"
 *   - 'connection_accepted' → "{userFrom} accepted your connection request"
 */
export const getNotifications = async (req, res, next) => {
  try {
    const { page, limit, skip } = paginationOptions(req.query);
    const filter = { userTo: req.user._id };

    // Optional: filter by read status (?isRead=false)
    if (req.query.isRead === "false") filter.isRead = false;
    if (req.query.isRead === "true") filter.isRead = true;

    const [notifications, total, unreadCount] = await Promise.all([
      Notification.find(filter)
        .populate({
          path: "userFrom",
          select: "firstName lastName",
          populate: {
            path: "profile",
            select: "profilePicture vanityUrl headline",
          },
        })
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      Notification.countDocuments(filter),
      // Always return total unread count for badge display
      Notification.countDocuments({ userTo: req.user._id, isRead: false }),
    ]);

    res.status(200).json({
      success: true,
      message: "Notifications fetched successfully.",
      data: {
        notifications,
        unreadCount,
        pagination: { total, page, limit, pages: Math.ceil(total / limit) },
      },
    });
  } catch (error) {
    next(error);
  }
};

// ─── MARK SINGLE NOTIFICATION AS READ ────────────────────────────────────────
/**
 * PATCH /api/v1/notifications/:notificationId/read
 * Marks a single notification as read.
 * Only the notification recipient can mark it.
 */
export const markOneAsRead = async (req, res, next) => {
  try {
    const { notificationId } = req.params;

    if (!isValidObjectId(notificationId)) {
      return next(createError("Invalid notification ID.", 400));
    }

    const notification = await Notification.findById(notificationId);
    if (!notification) {
      return next(createError("Notification not found.", 404));
    }

    // Ownership check
    if (notification.userTo.toString() !== req.user._id.toString()) {
      return next(
        createError("Forbidden. This notification does not belong to you.", 403)
      );
    }

    if (notification.isRead) {
      return res.status(200).json({
        success: true,
        message: "Notification was already marked as read.",
        data: { notification },
      });
    }

    notification.isRead = true;
    await notification.save();

    res.status(200).json({
      success: true,
      message: "Notification marked as read.",
      data: { notification },
    });
  } catch (error) {
    next(error);
  }
};

// ─── MARK ALL NOTIFICATIONS AS READ ──────────────────────────────────────────
/**
 * PATCH /api/v1/notifications/read-all
 * Marks ALL unread notifications for the authenticated user as read.
 * Uses updateMany for efficiency (single DB write).
 */
export const markAllAsRead = async (req, res, next) => {
  try {
    const result = await Notification.updateMany(
      { userTo: req.user._id, isRead: false },
      { $set: { isRead: true } }
    );

    res.status(200).json({
      success: true,
      message: `${result.modifiedCount} notification(s) marked as read.`,
      data: { modifiedCount: result.modifiedCount },
    });
  } catch (error) {
    next(error);
  }
};

// ─── DELETE SINGLE NOTIFICATION ───────────────────────────────────────────────
/**
 * DELETE /api/v1/notifications/:notificationId
 * Deletes a single notification.
 * Only the recipient can delete their own notifications.
 */
export const deleteNotification = async (req, res, next) => {
  try {
    const { notificationId } = req.params;

    if (!isValidObjectId(notificationId)) {
      return next(createError("Invalid notification ID.", 400));
    }

    const notification = await Notification.findById(notificationId);
    if (!notification) {
      return next(createError("Notification not found.", 404));
    }

    if (notification.userTo.toString() !== req.user._id.toString()) {
      return next(
        createError("Forbidden. This notification does not belong to you.", 403)
      );
    }

    await notification.deleteOne();

    res.status(200).json({
      success: true,
      message: "Notification deleted.",
      data: null,
    });
  } catch (error) {
    next(error);
  }
};
