import mongoose from "mongoose";

/**
 * Notification Schema — In-app notification system for user activity.
 *
 * Supported Notification Types & their `entityId` meaning:
 * ┌──────────────────────────┬────────────────────────────────────┐
 * │ type                     │ entityId references                │
 * ├──────────────────────────┼────────────────────────────────────┤
 * │ 'like'                   │ Post._id or Comment._id            │
 * │ 'comment'                │ Comment._id                        │
 * │ 'connection_request'     │ ConnectionRequest._id              │
 * │ 'connection_accepted'    │ ConnectionRequest._id              │
 * └──────────────────────────┴────────────────────────────────────┘
 *
 * Why a generic `entityId` instead of separate ref fields?
 *   - Keeps the schema flexible and extensible.
 *   - The notification `type` always tells the service layer which collection to query.
 *   - Adding new notification types (e.g., 'mention', 'share') requires ZERO schema changes.
 */
const notificationSchema = new mongoose.Schema(
  {
    /**
     * userTo: The user RECEIVING this notification (the notification bell owner).
     */
    userTo: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: [true, "Notification recipient is required"],
    },

    /**
     * userFrom: The user whose action TRIGGERED this notification.
     * (e.g., the person who liked your post, sent you a connection request, etc.)
     */
    userFrom: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: [true, "Notification sender is required"],
    },

    type: {
      type: String,
      enum: {
        values: [
          "like",
          "comment",
          "connection_request",
          "connection_accepted",
        ],
        message:
          "Type must be one of: like, comment, connection_request, connection_accepted",
      },
      required: [true, "Notification type is required"],
    },

    /**
     * Generic polymorphic reference.
     * The `type` field tells the application layer which collection this ID belongs to.
     * Not using mongoose's refPath here to keep it simple and avoid over-engineering.
     */
    entityId: {
      type: mongoose.Schema.Types.ObjectId,
      required: [true, "Entity ID is required"],
    },

    /**
     * Read status.
     * The notification bell count is derived from: count of {userTo, isRead: false}.
     */
    isRead: {
      type: Boolean,
      default: false,
    },
  },
  {
    timestamps: true,
  }
);

/**
 * Primary index: fetch all notifications for a user, unread first, sorted by newest.
 * Powers the notification bell dropdown.
 */
notificationSchema.index({ userTo: 1, isRead: 1, createdAt: -1 });

// Index for "mark all as read" operation: quickly find all unread for a user
notificationSchema.index({ userTo: 1, isRead: 1 });

const Notification = mongoose.model("Notification", notificationSchema);

export default Notification;
