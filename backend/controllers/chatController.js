import mongoose from "mongoose";
import Chat from "../models/Chat.js";
import User from "../models/User.js";
import { isValidObjectId, createError } from "../utils/helpers.js";

/**
 * POST /api/v1/chats/initialize
 * Expect target userId in req.body.
 * Check if a conversation document already exists where participants contains BOTH req.user.id and target userId.
 * If chat exists, return that chat document instantly.
 * If it doesn't exist, create a new Chat document with both users as participants, save it, and return it.
 */
export const initializeChat = async (req, res, next) => {
  try {
    const { userId } = req.body;
    const myId = req.user._id;

    if (!isValidObjectId(userId)) {
      return next(createError("Invalid user ID.", 400));
    }

    if (userId.toString() === myId.toString()) {
      return next(createError("You cannot chat with yourself.", 400));
    }

    const peerExists = await User.exists({ _id: userId });
    if (!peerExists) {
      return next(createError("User not found.", 404));
    }

    // Check if chat exists
    let chat = await Chat.findOne({
      participants: { $all: [myId, userId] },
    });

    if (!chat) {
      // Create new chat
      chat = await Chat.create({
        participants: [myId, userId],
      });
    }

    res.status(200).json({
      success: true,
      message: "Chat initialized successfully.",
      data: { chat },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/v1/chats
 * Fetch all active conversations for the logged-in user.
 * Use .populate('participants') and .populate('lastMessage') sorted by updatedAt: -1.
 */
export const getChats = async (req, res, next) => {
  try {
    const myId = req.user._id;

    const chats = await Chat.find({
      participants: myId,
    })
      .populate({
        path: "participants",
        select: "firstName lastName profilePicture",
        populate: {
          path: "profile",
          select: "headline",
        },
      })
      .populate("lastMessage")
      .sort({ updatedAt: -1 })
      .lean();

    const Message = (await import("../models/Message.js")).default;
    
    // Add unread count for each chat
    const chatsWithUnread = await Promise.all(
      chats.map(async (chat) => {
        const peer = chat.participants.find(p => p._id.toString() !== myId.toString());
        let unreadCount = 0;
        if (peer) {
          unreadCount = await Message.countDocuments({
            sender: peer._id,
            receiver: myId,
            isRead: false
          });
        }
        return { ...chat, unreadCount };
      })
    );

    res.status(200).json({
      success: true,
      message: "Chats fetched successfully.",
      data: { chats: chatsWithUnread },
    });
  } catch (error) {
    next(error);
  }
};
