import mongoose from "mongoose";
import ConnectionRequest from "../models/ConnectionRequest.js";
import User from "../models/User.js";
import Profile from "../models/Profile.js";
import Notification from "../models/Notification.js";
import {
  getBlockContext,
  isValidObjectId,
  createError,
  paginationOptions,
} from "../utils/helpers.js";
import { emitToUser } from "../utils/socketManager.js";

// ─── SEND CONNECTION REQUEST ───────────────────────────────────────────────────
/**
 * POST /api/v1/connections/request/:receiverId
 * Sends a connection request to another user.
 * Guards: cannot self-request, cannot re-request, cannot request blocked users.
 */
export const sendRequest = async (req, res, next) => {
  try {
    const { receiverId } = req.params;
    const senderId = req.user._id.toString();

    if (!isValidObjectId(receiverId)) {
      return next(createError("Invalid user ID.", 400));
    }

    if (senderId === receiverId) {
      return next(createError("You cannot send a connection request to yourself.", 400));
    }

    // Block check (bidirectional)
    const { blockedIdStrings } = await getBlockContext(senderId);
    if (blockedIdStrings.includes(receiverId)) {
      return next(createError("User not found.", 404));
    }

    // Verify receiver exists
    const receiver = await User.exists({ _id: receiverId });
    if (!receiver) return next(createError("User not found.", 404));

    // Check for any existing relationship (pending, accepted, or rejected)
    const existing = await ConnectionRequest.findOne({
      $or: [
        { sender: senderId, receiver: receiverId },
        { sender: receiverId, receiver: senderId },
      ],
    });

    if (existing) {
      if (existing.status === "accepted") {
        return next(createError("You are already connected with this user.", 409));
      }
      if (existing.status === "pending") {
        return next(
          createError("A connection request is already pending with this user.", 409)
        );
      }
      if (existing.status === "rejected") {
        // Allow re-sending after rejection — reset the document
        existing.status = "pending";
        existing.sender = req.user._id;
        existing.receiver = new mongoose.Types.ObjectId(receiverId);
        await existing.save();

        const resentNotif = await Notification.create({
          userTo: new mongoose.Types.ObjectId(receiverId),
          userFrom: req.user._id,
          type: "connection_request",
          entityId: existing._id,
        });

        // Live push — silently no-ops if receiver is offline
        emitToUser(receiverId, "new_notification", {
          type: "connection_request",
          userFrom: {
            _id: req.user._id,
            firstName: req.user.firstName,
            lastName: req.user.lastName,
          },
          entityId: existing._id,
          notificationId: resentNotif._id,
        });

        return res.status(200).json({
          success: true,
          message: "Connection request re-sent.",
          data: { connectionRequest: existing },
        });
      }
    }

    const connectionRequest = await ConnectionRequest.create({
      sender: req.user._id,
      receiver: new mongoose.Types.ObjectId(receiverId),
    });

    const connReqNotif = await Notification.create({
      userTo: new mongoose.Types.ObjectId(receiverId),
      userFrom: req.user._id,
      type: "connection_request",
      entityId: connectionRequest._id,
    });

    // Live push — silently no-ops if receiver is offline
    emitToUser(receiverId, "new_notification", {
      type: "connection_request",
      userFrom: {
        _id: req.user._id,
        firstName: req.user.firstName,
        lastName: req.user.lastName,
      },
      entityId: connectionRequest._id,
      notificationId: connReqNotif._id,
    });

    res.status(201).json({
      success: true,
      message: "Connection request sent.",
      data: { connectionRequest },
    });
  } catch (error) {
    next(error);
  }
};

// ─── ACCEPT CONNECTION REQUEST ────────────────────────────────────────────────
/**
 * PUT /api/v1/connections/accept/:requestId
 * Accepts a pending connection request.
 * Only the RECEIVER of the request can accept it.
 */
export const acceptRequest = async (req, res, next) => {
  try {
    const { requestId } = req.params;

    if (!isValidObjectId(requestId)) {
      return next(createError("Invalid request ID.", 400));
    }

    const request = await ConnectionRequest.findById(requestId);
    if (!request) return next(createError("Connection request not found.", 404));

    // Only the receiver can accept
    if (request.receiver.toString() !== req.user._id.toString()) {
      return next(
        createError("Forbidden. Only the request receiver can accept.", 403)
      );
    }

    if (request.status !== "pending") {
      return next(
        createError(`Cannot accept a request with status: '${request.status}'.`, 400)
      );
    }

    request.status = "accepted";
    await request.save();

    // Sync User.connections array and automatically follow each other
    await User.findByIdAndUpdate(request.sender, {
      $addToSet: { 
        connections: request.receiver,
        following: request.receiver,
        followers: request.receiver
      },
    });
    await User.findByIdAndUpdate(request.receiver, {
      $addToSet: { 
        connections: request.sender,
        following: request.sender,
        followers: request.sender
      },
    });

    // Notify the original sender that their request was accepted
    const acceptedNotif = await Notification.create({
      userTo: request.sender,
      userFrom: req.user._id,
      type: "connection_accepted",
      entityId: request._id,
    });

    // Live push — silently no-ops if original sender is offline
    emitToUser(request.sender.toString(), "new_notification", {
      type: "connection_accepted",
      userFrom: {
        _id: req.user._id,
        firstName: req.user.firstName,
        lastName: req.user.lastName,
      },
      entityId: request._id,
      notificationId: acceptedNotif._id,
    });

    res.status(200).json({
      success: true,
      message: "Connection request accepted.",
      data: { connectionRequest: request },
    });
  } catch (error) {
    next(error);
  }
};

// ─── REJECT CONNECTION REQUEST ────────────────────────────────────────────────
/**
 * PUT /api/v1/connections/reject/:requestId
 * Rejects a pending connection request.
 * Only the RECEIVER can reject. No notification sent (avoids rejection spam).
 */
export const rejectRequest = async (req, res, next) => {
  try {
    const { requestId } = req.params;

    if (!isValidObjectId(requestId)) {
      return next(createError("Invalid request ID.", 400));
    }

    const request = await ConnectionRequest.findById(requestId);
    if (!request) return next(createError("Connection request not found.", 404));

    if (request.receiver.toString() !== req.user._id.toString()) {
      return next(
        createError("Forbidden. Only the request receiver can reject.", 403)
      );
    }

    if (request.status !== "pending") {
      return next(
        createError(`Cannot reject a request with status: '${request.status}'.`, 400)
      );
    }

    // Delete the pending document from the database
    await request.deleteOne();

    res.status(200).json({
      success: true,
      message: "Connection request rejected.",
      data: null,
    });
  } catch (error) {
    next(error);
  }
};

// ─── REMOVE CONNECTION ────────────────────────────────────────────────────────
/**
 * DELETE /api/v1/connections/:connectionUserId
 * Removes an existing 1st-degree connection.
 * Either party in the connection can remove it.
 */
export const removeConnection = async (req, res, next) => {
  try {
    const { connectionUserId } = req.params;
    const requesterId = req.user._id.toString();

    if (!isValidObjectId(connectionUserId)) {
      return next(createError("Invalid user ID.", 400));
    }

    const connection = await ConnectionRequest.findOne({
      status: "accepted",
      $or: [
        { sender: requesterId, receiver: connectionUserId },
        { sender: connectionUserId, receiver: requesterId },
      ],
    });

    if (!connection) {
      return next(createError("You are not connected with this user.", 404));
    }

    await ConnectionRequest.findByIdAndDelete(connection._id);

    // Sync User.connections array and automatically unfollow each other
    await User.findByIdAndUpdate(connection.sender, {
      $pull: { 
        connections: connection.receiver,
        following: connection.receiver,
        followers: connection.receiver
      },
    });
    await User.findByIdAndUpdate(connection.receiver, {
      $pull: { 
        connections: connection.sender,
        following: connection.sender,
        followers: connection.sender
      },
    });

    res.status(200).json({
      success: true,
      message: "Connection removed.",
      data: null,
    });
  } catch (error) {
    next(error);
  }
};

// ─── GET CONNECTIONS ──────────────────────────────────────────────────────────
/**
 * GET /api/v1/connections
 * Lists all 1st-degree connections of the authenticated user.
 * Populates name and profile for display.
 */
export const getConnections = async (req, res, next) => {
  try {
    const userId = req.user._id;
    const { page, limit, skip } = paginationOptions(req.query);

    const filter = {
      status: "accepted",
      $or: [{ sender: userId }, { receiver: userId }],
    };

    const [connections, total] = await Promise.all([
      ConnectionRequest.find(filter)
        .populate({
          path: "sender",
          select: "firstName lastName",
          populate: { path: "profile", select: "headline profilePicture vanityUrl" },
        })
        .populate({
          path: "receiver",
          select: "firstName lastName",
          populate: { path: "profile", select: "headline profilePicture vanityUrl" },
        })
        .sort({ updatedAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      ConnectionRequest.countDocuments(filter),
    ]);

    // Normalize: always return the OTHER person (not the requester)
    const normalized = connections.map((conn) => {
      const isUserSender = conn.sender._id.toString() === userId.toString();
      return {
        connectionId: conn._id,
        connectedAt: conn.updatedAt,
        user: isUserSender ? conn.receiver : conn.sender,
      };
    });

    res.status(200).json({
      success: true,
      message: "Connections fetched successfully.",
      data: {
        connections: normalized,
        pagination: { total, page, limit, pages: Math.ceil(total / limit) },
      },
    });
  } catch (error) {
    next(error);
  }
};

// ─── PEOPLE YOU MAY KNOW (PYMK) ───────────────────────────────────────────────
/**
 * GET /api/v1/connections/pymk
 *
 * Suggests 2nd-degree connections using MongoDB Aggregation Pipeline.
 * Algorithm:
 *   1. Get current user's 1st-degree connections (connectedIds).
 *   2. Get block list (bidirectional).
 *   3. Get all pending request IDs (sent/received).
 *   4. Run aggregation on ConnectionRequest to find users connected to our connections.
 *   5. Those users (minus self, existing connections, blocked, pending) = candidates.
 *   6. Count how many mutual connections each candidate has.
 *   7. Sort by mutualCount descending → most relevant suggestions first.
 */
export const getPYMK = async (req, res, next) => {
  try {
    const userId = req.user._id;
    const { limit } = paginationOptions(req.query);

    // ── Step 1: Get 1st-degree connection IDs ────────────────────────────────
    const myConnectionDocs = await ConnectionRequest.find({
      status: "accepted",
      $or: [{ sender: userId }, { receiver: userId }],
    })
      .select("sender receiver")
      .lean();

    const connectedIds = myConnectionDocs.map((c) =>
      c.sender.toString() === userId.toString() ? c.receiver : c.sender
    );

    // ── Step 2: Block context ─────────────────────────────────────────────────
    const { blockedIds } = await getBlockContext(userId.toString());

    const currentUser = await User.findById(userId).select("following").lean();
    const followingObjectIds = (currentUser?.following || []).map(id => 
      id instanceof mongoose.Types.ObjectId ? id : new mongoose.Types.ObjectId(id.toString())
    );

    // ── Step 4: Build exclusion set ───────────────────────────────────────────
    const excludeIds = [
      userId,
      ...connectedIds,
      ...blockedIds,
    ].map((id) =>
      id instanceof mongoose.Types.ObjectId
        ? id
        : new mongoose.Types.ObjectId(id.toString())
    );

    // ── Step 5-7: PYMK Aggregation ────────────────────────────────────────────
    if (connectedIds.length === 0) {
      // New user with no connections — return fallback suggestions (newest/popular)
      const fallbackUsers = await User.find({ _id: { $ne: userId, $nin: blockedIds } })
        .sort({ createdAt: -1 })
        .limit(limit)
        .select("firstName lastName profilePicture profile")
        .populate("profile", "headline vanityUrl")
        .lean();

      const fallbackSuggestions = fallbackUsers.map(u => ({
        _id: u._id,
        mutualCount: 0,
        user: u
      }));

      return res.status(200).json({
        success: true,
        message: "People you may know fetched (fallback).",
        data: { suggestions: fallbackSuggestions },
      });
    }

    const connectedObjectIds = connectedIds.map((id) =>
      id instanceof mongoose.Types.ObjectId
        ? id
        : new mongoose.Types.ObjectId(id.toString())
    );

    const suggestions = await ConnectionRequest.aggregate([
      // Find all accepted connections of my 1st-degree connections
      {
        $match: {
          status: "accepted",
          $or: [
            { sender: { $in: connectedObjectIds } },
            { receiver: { $in: connectedObjectIds } },
          ],
        },
      },
      // Determine which end of the connection is my 1st-degree contact
      // and which end is the candidate (2nd degree)
      {
        $addFields: {
          mutualContact: {
            $cond: {
              if: { $in: ["$sender", connectedObjectIds] },
              then: "$sender",
              else: "$receiver",
            },
          },
          candidate: {
            $cond: {
              if: { $in: ["$sender", connectedObjectIds] },
              then: "$receiver",
              else: "$sender",
            },
          },
        },
      },
      // Exclude current user, existing connections, blocked users, pending
      {
        $match: {
          candidate: { $nin: excludeIds },
        },
      },
      // Group by candidate — count mutual connections and collect mutual contacts
      {
        $group: {
          _id: "$candidate",
          mutualCount: { $sum: 1 },
          mutualConnections: { $addToSet: "$mutualContact" },
        },
      },
      // Sort by most mutuals first
      { $sort: { mutualCount: -1 } },
      { $limit: limit },
      // Join user info
      {
        $lookup: {
          from: "users",
          localField: "_id",
          foreignField: "_id",
          as: "userInfo",
        },
      },
      { $unwind: "$userInfo" },
      // Join profile info
      {
        $lookup: {
          from: "profiles",
          localField: "_id",
          foreignField: "user",
          as: "profileInfo",
        },
      },
      {
        $unwind: {
          path: "$profileInfo",
          preserveNullAndEmpty: true,
        },
      },
      // Join connection status
      {
        $lookup: {
          from: "connectionrequests",
          let: { candidateId: "$_id" },
          pipeline: [
            {
              $match: {
                $expr: {
                  $or: [
                    { $and: [{ $eq: ["$sender", new mongoose.Types.ObjectId(userId.toString())] }, { $eq: ["$receiver", "$$candidateId"] }] },
                    { $and: [{ $eq: ["$receiver", new mongoose.Types.ObjectId(userId.toString())] }, { $eq: ["$sender", "$$candidateId"] }] }
                  ]
                }
              }
            }
          ],
          as: "connectionInfo"
        }
      },
      {
        $addFields: {
          connectionStatus: {
            $cond: {
              if: { $gt: [{ $size: "$connectionInfo" }, 0] },
              then: { $arrayElemAt: ["$connectionInfo.status", 0] },
              else: "none"
            }
          },
          isFollowing: {
            $in: ["$_id", followingObjectIds]
          }
        }
      },
      // Shape output
      {
        $project: {
          _id: 0,
          userId: "$_id",
          mutualCount: 1,
          mutualConnections: 1,
          firstName: "$userInfo.firstName",
          lastName: "$userInfo.lastName",
          headline: "$profileInfo.headline",
          profilePicture: "$profileInfo.profilePicture",
          vanityUrl: "$profileInfo.vanityUrl",
          connectionStatus: 1,
          isFollowing: 1,
        },
      },
    ]);

    res.status(200).json({
      success: true,
      message: "People you may know fetched successfully.",
      data: { suggestions },
    });
  } catch (error) {
    next(error);
  }
};

// ─── GET PENDING REQUESTS ─────────────────────────────────────────────────────
/**
 * GET /api/v1/connections/pending
 * Returns all incoming pending connection requests for the authenticated user.
 * Used by the My Network tab to show "People who want to connect with you".
 */
export const getPendingRequests = async (req, res, next) => {
  try {
    const userId = req.user._id;
    const { page, limit, skip } = paginationOptions(req.query);

    const [requests, total] = await Promise.all([
      ConnectionRequest.find({ receiver: userId, status: "pending" })
        .populate({
          path: "sender",
          select: "firstName lastName profilePicture",
          populate: { path: "profile", select: "headline profilePicture vanityUrl" },
        })
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      ConnectionRequest.countDocuments({ receiver: userId, status: "pending" }),
    ]);

    res.status(200).json({
      success: true,
      message: "Pending requests fetched.",
      data: {
        requests,
        pagination: { total, page, limit, pages: Math.ceil(total / limit) },
      },
    });
  } catch (error) {
    next(error);
  }
};

