import mongoose from "mongoose";

/**
 * Message Schema — Stores direct messages (DMs) between two users.
 *
 * Architecture:
 *   - Every message is its own document (NOT embedded in a Conversation document).
 *   - This allows efficient pagination, read-receipts, and future Socket.io integration.
 *   - "Conversations" are derived by querying: messages where
 *     (sender === A && receiver === B) OR (sender === B && receiver === A),
 *     sorted by createdAt.
 *
 * Future (Socket.io):
 *   When real-time messaging is added, the `isRead` field is updated via
 *   `Message.findByIdAndUpdate()` after the receiver's socket acknowledges receipt.
 */
const messageSchema = new mongoose.Schema(
  {
    sender: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: [true, "Sender is required"],
    },

    receiver: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: [true, "Receiver is required"],
    },

    text: {
      type: String,
      required: [true, "Message text is required"],
      trim: true,
      maxlength: [5000, "Message cannot exceed 5000 characters"],
    },

    /**
     * Read receipt flag.
     * Set to `true` by the server when the receiver retrieves or views the message.
     * Used for the "seen" indicator in the UI.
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
 * Compound index for conversation thread queries.
 * Fetches all messages between user A and user B sorted by time.
 * Both directions are needed (A→B and B→A).
 */
messageSchema.index({ sender: 1, receiver: 1, createdAt: 1 });
messageSchema.index({ receiver: 1, sender: 1, createdAt: 1 });

// Index for unread message counts: "how many unread messages does user X have?"
messageSchema.index({ receiver: 1, isRead: 1 });

const Message = mongoose.model("Message", messageSchema);

export default Message;
