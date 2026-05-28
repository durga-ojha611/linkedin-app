import mongoose from "mongoose";

/**
 * ConnectionRequest Schema — Manages the full connection lifecycle between two users.
 *
 * Lifecycle:
 *   sender sends request → status: 'pending'
 *   receiver accepts     → status: 'accepted'  (they are now 1st-degree connections)
 *   receiver rejects     → status: 'rejected'
 *
 * Design Note:
 *   We store ONE document per connection pair (not two). The unique compound index on
 *   [sender, receiver] prevents duplicate requests.
 */
const connectionRequestSchema = new mongoose.Schema(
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

    status: {
      type: String,
      enum: {
        values: ["pending", "accepted", "rejected"],
        message: "Status must be one of: pending, accepted, rejected",
      },
      default: "pending",
    },
  },
  {
    timestamps: true,
  }
);

/**
 * Compound unique index: prevents duplicate connection requests between the same pair.
 * Also enables efficient query: "find all pending requests for user X".
 */
connectionRequestSchema.index({ sender: 1, receiver: 1 }, { unique: true });

// Index for quickly fetching all requests received by a user
connectionRequestSchema.index({ receiver: 1, status: 1 });

// Index for quickly fetching all requests sent by a user
connectionRequestSchema.index({ sender: 1, status: 1 });

const ConnectionRequest = mongoose.model(
  "ConnectionRequest",
  connectionRequestSchema
);

export default ConnectionRequest;
