import mongoose from "mongoose";
import Message from "../models/Message.js";
import User from "../models/User.js";
import { isValidObjectId, createError } from "../utils/helpers.js";

// ─── GET CONVERSATION HISTORY ─────────────────────────────────────────────────
/**
 * GET /api/v1/messages/:peerId
 *
 * Fetches the full chronological message thread between the authenticated user
 * and the specified peer.
 *
 * Performance:
 *   - `.lean()` returns plain JS objects (no Mongoose overhead) — critical for
 *     high-frequency message queries.
 *   - `.select()` strips unused fields to reduce wire payload size.
 *   - The compound index on (sender, receiver, createdAt) on the Message schema
 *     ensures this query is O(log n) on the index, not a full collection scan.
 *
 * Side effect:
 *   - Marks all unread messages FROM the peer TO the current user as read
 *     in a single atomic updateMany (the "seen" receipt mechanism).
 *
 * @access Private
 */
export const getConversation = async (req, res, next) => {
  try {
    const { peerId } = req.params;
    const myId = req.user._id;

    if (!isValidObjectId(peerId)) {
      return next(createError("Invalid user ID.", 400));
    }

    // Verify peer exists
    const peerExists = await User.exists({ _id: peerId });
    if (!peerExists) {
      return next(createError("User not found.", 404));
    }

    const peerObjectId = new mongoose.Types.ObjectId(peerId);

    // Fetch messages in BOTH directions between the two users, sorted oldest → newest
    const messages = await Message.find({
      $or: [
        { sender: myId, receiver: peerObjectId },
        { sender: peerObjectId, receiver: myId },
      ],
    })
      .select("sender receiver text isRead createdAt") // only fields the UI needs
      .sort({ createdAt: 1 })                          // chronological — oldest first
      .lean();                                         // plain objects, no Mongoose overhead

    // Mark all unread messages FROM peer TO me as read (the "seen" receipt)
    // Fire-and-forget — don't await; read receipts are non-blocking
    Message.updateMany(
      { sender: peerObjectId, receiver: myId, isRead: false },
      { $set: { isRead: true } }
    ).exec();

    res.status(200).json({
      success: true,
      message: "Conversation fetched successfully.",
      data: { messages },
    });
  } catch (error) {
    next(error);
  }
};

// ─── GET CONVERSATION LIST (INBOX) ────────────────────────────────────────────
/**
 * GET /api/v1/messages
 *
 * Returns the user's inbox: a list of unique conversation partners, each with
 * their most recent message and an unread count. Powers the messaging sidebar.
 *
 * Implementation:
 *   MongoDB aggregation — groups all messages involving the current user,
 *   picks the latest per peer, and joins user + profile data.
 *
 * @access Private
 */
export const getInbox = async (req, res, next) => {
  try {
    const myId = req.user._id;

    const conversations = await Message.aggregate([
      // Step 1: Find all messages where the current user is sender or receiver
      {
        $match: {
          $or: [{ sender: myId }, { receiver: myId }],
        },
      },
      // Step 2: Derive the "other person" in the conversation
      {
        $addFields: {
          peer: {
            $cond: {
              if: { $eq: ["$sender", myId] },
              then: "$receiver",
              else: "$sender",
            },
          },
        },
      },
      // Step 3: Group by peer — keep only the latest message per conversation
      {
        $sort: { createdAt: -1 },
      },
      {
        $group: {
          _id: "$peer",
          lastMessage: { $first: "$$ROOT" },
          // Count unread messages FROM peer TO me
          unreadCount: {
            $sum: {
              $cond: [
                {
                  $and: [
                    { $eq: ["$receiver", myId] },
                    { $eq: ["$isRead", false] },
                  ],
                },
                1,
                0,
              ],
            },
          },
        },
      },
      // Step 4: Sort conversations by most recent first
      { $sort: { "lastMessage.createdAt": -1 } },
      // Step 5: Limit to 50 conversations (inbox pagination can be added later)
      { $limit: 50 },
      // Step 6: Join peer's user record
      {
        $lookup: {
          from: "users",
          localField: "_id",
          foreignField: "_id",
          as: "peerUser",
        },
      },
      { $unwind: "$peerUser" },
      // Step 7: Join peer's profile
      {
        $lookup: {
          from: "profiles",
          localField: "_id",
          foreignField: "user",
          as: "peerProfile",
        },
      },
      {
        $unwind: {
          path: "$peerProfile",
          preserveNullAndEmpty: true,
        },
      },
      // Step 8: Shape output
      {
        $project: {
          _id: 0,
          peerId: "$_id",
          firstName: "$peerUser.firstName",
          lastName: "$peerUser.lastName",
          profilePicture: "$peerProfile.profilePicture",
          vanityUrl: "$peerProfile.vanityUrl",
          headline: "$peerProfile.headline",
          unreadCount: 1,
          lastMessage: {
            _id: "$lastMessage._id",
            text: "$lastMessage.text",
            sender: "$lastMessage.sender",
            isRead: "$lastMessage.isRead",
            createdAt: "$lastMessage.createdAt",
          },
        },
      },
    ]);

    res.status(200).json({
      success: true,
      message: "Inbox fetched successfully.",
      data: { conversations },
    });
  } catch (error) {
    next(error);
  }
};
