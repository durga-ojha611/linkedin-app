import mongoose from "mongoose";
import Post, { REACTION_TYPES } from "../models/Post.js";
import Comment from "../models/Comment.js";
import Notification from "../models/Notification.js";
import {
  getBlockContext,
  isValidObjectId,
  createError,
  paginationOptions,
} from "../utils/helpers.js";
import { emitToUser } from "../utils/socketManager.js";
import { uploadToCloudinary } from "../utils/cloudinaryUploader.js";

// ─── CREATE POST ───────────────────────────────────────────────────────────────
/**
 * POST /api/v1/posts
 * Creates a new feed post. At least one of text, imageUrl, or videoUrl is required.
 */
export const createPost = async (req, res, next) => {
  try {
    const { text } = req.body;
    let mediaUrls = [];
    let mediaType = "none";

    if (!text && (!req.files || req.files.length === 0)) {
      return next(createError("Post must contain at least text or media.", 400));
    }

    if (req.files && req.files.length > 0) {
      if (req.files.length > 5) {
        return next(createError("Maximum of 5 media files allowed per post.", 400));
      }

      // Check sizes and infer primary media type
      let hasVideo = false;
      for (const file of req.files) {
        const isImage = file.mimetype.startsWith("image/");
        const isVideo = file.mimetype.startsWith("video/");
        
        if (isVideo) hasVideo = true;

        if (isImage && file.size > 5 * 1024 * 1024) {
          return next(createError("Image file size limit exceeded. Maximum allowed size is 5MB.", 400));
        }
      }

      mediaType = hasVideo ? "video" : "image";

      // Upload all files concurrently
      const uploadPromises = req.files.map(async (file) => {
        const isVideo = file.mimetype.startsWith("video/");
        const folder = isVideo ? "videos" : "images";
        const result = await uploadToCloudinary(file.buffer, folder, "auto");
        return result.secure_url;
      });

      mediaUrls = await Promise.all(uploadPromises);
    }

    const post = await Post.create({
      user: req.user._id,
      text: text?.trim(),
      mediaUrls,
      mediaType,
    });

    // Populate user to support immediate frontend optimistic rendering
    await post.populate({
      path: "user",
      select: "firstName lastName",
      populate: { path: "profile", select: "headline profilePicture vanityUrl" },
    });

    res.status(201).json({
      success: true,
      message: "Post created successfully.",
      data: { post },
    });
  } catch (error) {
    next(error);
  }
};

// ─── GET ALL POSTS (FEED) ──────────────────────────────────────────────────────
/**
 * GET /api/v1/posts
 * Returns a paginated feed of posts, excluding blocked users' content.
 * Populates author name and profile picture for feed display.
 */
export const getAllPosts = async (req, res, next) => {
  try {
    const { blockedIds } = await getBlockContext(req.user._id.toString());
    const { page, limit, skip } = paginationOptions(req.query);

    const filter = { user: { $nin: blockedIds } };
    
    // Author filter for Profile Page Activity feed
    if (req.query.authorId) {
      filter.user = req.query.authorId;
    }

    const [posts, total] = await Promise.all([
      Post.find(filter)
        .populate({
          path: "user",
          select: "firstName lastName profilePicture",
          populate: { path: "profile", select: "headline profilePicture vanityUrl" },
        })
        .populate({
          path: "originalPost",
          populate: {
            path: "user",
            select: "firstName lastName profilePicture",
            populate: { path: "profile", select: "headline profilePicture vanityUrl" },
          },
        })
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      Post.countDocuments(filter),
    ]);

    // Backward compatibility mapping for old posts with imageUrl/videoUrl
    const mappedPosts = posts.map(p => {
      if (!p.mediaUrl && (p.imageUrl || p.videoUrl)) {
        p.mediaUrl = p.imageUrl || p.videoUrl;
        p.mediaType = p.imageUrl ? "image" : "video";
      }
      return p;
    });

    res.status(200).json({
      success: true,
      message: "Feed fetched successfully.",
      data: {
        posts: mappedPosts,
        pagination: { total, page, limit, pages: Math.ceil(total / limit) },
      },
    });
  } catch (error) {
    next(error);
  }
};

// ─── GET POST BY ID ────────────────────────────────────────────────────────────
/**
 * GET /api/v1/posts/:postId
 * Returns a single post with author info. Respects block lists.
 */
export const getPostById = async (req, res, next) => {
  try {
    const { postId } = req.params;

    if (!isValidObjectId(postId)) {
      return next(createError("Invalid post ID.", 400));
    }

    const post = await Post.findById(postId)
      .populate({
        path: "user",
        select: "firstName lastName",
        populate: { path: "profile", select: "headline profilePicture vanityUrl" },
      })
      .populate({
        path: "originalPost",
        populate: { path: "user", select: "firstName lastName" },
      })
      .lean();

    if (!post) {
      return next(createError("Post not found.", 404));
    }

    // Block check
    const { blockedIdStrings } = await getBlockContext(req.user._id.toString());
    if (blockedIdStrings.includes(post.user._id.toString())) {
      return next(createError("Post not found.", 404));
    }

    res.status(200).json({
      success: true,
      message: "Post fetched successfully.",
      data: { post },
    });
  } catch (error) {
    next(error);
  }
};

// ─── GET COMMENTS ──────────────────────────────────────────────────────────────
/**
 * GET /api/v1/posts/:postId/comments
 * Fetch all top-level comments for a given post, populated with author details.
 */
export const getComments = async (req, res, next) => {
  try {
    const { postId } = req.params;

    if (!isValidObjectId(postId)) {
      return next(createError("Invalid post ID.", 400));
    }

    const post = await Post.findById(postId);
    if (!post) {
      return next(createError("Post not found.", 404));
    }

    const comments = await Comment.find({ post: postId, parentCommentId: null })
      .populate("user", "firstName lastName profilePicture avatar")
      .sort({ createdAt: -1 }) // Newest first
      .lean();

    res.status(200).json({
      success: true,
      data: { comments },
    });
  } catch (error) {
    next(error);
  }
};

// ─── UPDATE POST ───────────────────────────────────────────────────────────────
/**
 * PUT /api/v1/posts/:postId
 * Updates a post's text. Only the post author can update.
 * Media (imageUrl/videoUrl) changes are handled separately via upload endpoints.
 */
export const updatePost = async (req, res, next) => {
  try {
    const { postId } = req.params;
    const { text } = req.body;

    if (!isValidObjectId(postId)) {
      return next(createError("Invalid post ID.", 400));
    }

    if (!text || !text.trim()) {
      return next(createError("Updated post text cannot be empty.", 400));
    }

    const post = await Post.findById(postId);
    if (!post) return next(createError("Post not found.", 404));

    // Ownership validation
    if (post.user.toString() !== req.user._id.toString()) {
      return next(
        createError("Forbidden. You can only edit your own posts.", 403)
      );
    }

    post.text = text.trim();
    await post.save();

    res.status(200).json({
      success: true,
      message: "Post updated successfully.",
      data: { post },
    });
  } catch (error) {
    next(error);
  }
};

// ─── DELETE POST ───────────────────────────────────────────────────────────────
/**
 * DELETE /api/v1/posts/:postId
 * Deletes a post and all its associated comments.
 * Only the post owner can delete.
 */
export const deletePost = async (req, res, next) => {
  try {
    const { postId } = req.params;

    if (!isValidObjectId(postId)) {
      return next(createError("Invalid post ID.", 400));
    }

    const post = await Post.findById(postId);
    if (!post) return next(createError("Post not found.", 404));

    // Ownership validation
    if (post.user.toString() !== req.user._id.toString()) {
      return next(
        createError("Forbidden. You can only delete your own posts.", 403)
      );
    }

    // Cascade-delete all comments belonging to this post
    await Comment.deleteMany({ post: postId });

    await post.deleteOne();

    res.status(200).json({
      success: true,
      message: "Post and its comments deleted successfully.",
      data: null,
    });
  } catch (error) {
    next(error);
  }
};

// ─── HANDLE REACTION ──────────────────────────────────────────────────────────
/**
 * POST /api/v1/posts/:postId/react
 * Handles 7-type reactions with toggle and switch logic:
 *   - No existing reaction → ADD reaction
 *   - Same reaction type   → REMOVE reaction (toggle off)
 *   - Different type       → SWITCH reaction type
 *
 * Also creates a notification for the post author (unless author is reactor).
 */
export const handleReaction = async (req, res, next) => {
  try {
    const { postId } = req.params;
    const { type } = req.body;

    if (!isValidObjectId(postId)) {
      return next(createError("Invalid post ID.", 400));
    }

    if (!type || !REACTION_TYPES.includes(type)) {
      return next(
        createError(
          `Invalid reaction type. Must be one of: ${REACTION_TYPES.join(", ")}.`,
          400
        )
      );
    }

    const post = await Post.findById(postId);
    if (!post) return next(createError("Post not found.", 404));

    // Block check
    const { blockedIdStrings } = await getBlockContext(req.user._id.toString());
    if (blockedIdStrings.includes(post.user.toString())) {
      return next(createError("Post not found.", 404));
    }

    const userId = req.user._id.toString();
    const existingReactionIdx = post.reactions.findIndex(
      (r) => r.user.toString() === userId
    );

    let action; // 'added' | 'removed' | 'switched'

    if (existingReactionIdx === -1) {
      // No reaction → ADD
      post.reactions.push({ user: req.user._id, type });
      action = "added";
    } else if (post.reactions[existingReactionIdx].type === type) {
      // Same type → REMOVE (toggle off)
      post.reactions.splice(existingReactionIdx, 1);
      action = "removed";
    } else {
      // Different type → SWITCH
      post.reactions[existingReactionIdx].type = type;
      action = "switched";
    }

    await post.save();

    // Create notification (only on add/switch, not on removal; skip self-reactions)
    if (action !== "removed" && post.user.toString() !== userId) {
      // Upsert notification: prevent duplicate like notifications
      const reactionNotif = await Notification.findOneAndUpdate(
        {
          userTo: post.user,
          userFrom: req.user._id,
          type: "like",
          entityId: post._id,
        },
        {
          userTo: post.user,
          userFrom: req.user._id,
          type: "like",
          entityId: post._id,
          isRead: false,
        },
        { upsert: true, new: true }
      );

      // Live push — silently no-ops if post owner is offline
      emitToUser(post.user.toString(), "new_notification", {
        type: "like",
        userFrom: {
          _id: req.user._id,
          firstName: req.user.firstName,
          lastName: req.user.lastName,
        },
        entityId: post._id,
        notificationId: reactionNotif._id,
      });
    }

    res.status(200).json({
      success: true,
      message: `Reaction ${action} successfully.`,
      data: {
        action,
        reactionType: action !== "removed" ? type : null,
        reactionCount: post.reactions.length,
      },
    });
  } catch (error) {
    next(error);
  }
};

// ─── SHARE POST ────────────────────────────────────────────────────────────────
/**
 * POST /api/v1/posts/:postId/share
 * Creates a new post referencing the originalPost.
 * Increments the originalPost's shareCount atomically.
 * Shared posts cannot be re-shared (only original posts can be shared).
 */
export const sharePost = async (req, res, next) => {
  try {
    const { postId } = req.params;
    const { text } = req.body;

    if (!isValidObjectId(postId)) {
      return next(createError("Invalid post ID.", 400));
    }

    const originalPost = await Post.findById(postId);
    if (!originalPost) return next(createError("Post not found.", 404));

    // Prevent sharing a share (no chain reposts)
    if (originalPost.originalPost) {
      return next(
        createError(
          "You can only share original posts, not reposts.",
          400
        )
      );
    }

    // Block check
    const { blockedIdStrings } = await getBlockContext(req.user._id.toString());
    if (blockedIdStrings.includes(originalPost.user.toString())) {
      return next(createError("Post not found.", 404));
    }

    // Create the share post and increment shareCount atomically in parallel
    const [sharedPost] = await Promise.all([
      Post.create({
        user: req.user._id,
        text: text?.trim() || "",
        originalPost: originalPost._id,
      }),
      Post.findByIdAndUpdate(postId, { $inc: { shareCount: 1 } }),
    ]);

    await sharedPost.populate({
      path: "originalPost",
      populate: { path: "user", select: "firstName lastName" },
    });

    res.status(201).json({
      success: true,
      message: "Post shared successfully.",
      data: { post: sharedPost },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/v1/posts/:postId/repost
 * Purely reposts another user's post without adding text.
 * Sets isRepost: true.
 */
export const repostPost = async (req, res, next) => {
  try {
    const { postId } = req.params;

    if (!isValidObjectId(postId)) {
      return next(createError("Invalid post ID.", 400));
    }

    const originalPost = await Post.findById(postId);
    if (!originalPost) return next(createError("Post not found.", 404));

    if (originalPost.originalPost) {
      return next(createError("You can only repost original posts.", 400));
    }

    const { blockedIdStrings } = await getBlockContext(req.user._id.toString());
    if (blockedIdStrings.includes(originalPost.user.toString())) {
      return next(createError("Post not found.", 404));
    }

    // Check if already reposted using the repostedBy array
    if (originalPost.repostedBy && originalPost.repostedBy.includes(req.user._id)) {
      return res.status(400).json({
        success: false,
        message: "This post is already reposted by you.",
      });
    }

    const [repostedPost] = await Promise.all([
      Post.create({
        user: req.user._id,
        originalPost: originalPost._id,
        isRepost: true,
      }),
      Post.findByIdAndUpdate(postId, { 
        $inc: { shareCount: 1 },
        $push: { repostedBy: req.user._id }
      }),
    ]);

    await repostedPost.populate({
      path: "originalPost",
      populate: { path: "user", select: "firstName lastName profilePicture headline" },
    });

    res.status(201).json({
      success: true,
      message: "Post reposted successfully.",
      data: { post: repostedPost },
    });
  } catch (error) {
    next(error);
  }
};

// ─── ADD COMMENT ───────────────────────────────────────────────────────────────
/**
 * POST /api/v1/posts/:postId/comments
 * Adds a top-level comment to a post.
 * Creates a 'comment' notification for the post author.
 */
export const addComment = async (req, res, next) => {
  try {
    const { postId } = req.params;
    const { text } = req.body;

    if (!isValidObjectId(postId)) {
      return next(createError("Invalid post ID.", 400));
    }

    if (!text || !text.trim()) {
      return next(createError("Comment text is required.", 400));
    }

    const post = await Post.findById(postId);
    if (!post) return next(createError("Post not found.", 404));

    // Block check
    const { blockedIdStrings } = await getBlockContext(req.user._id.toString());
    if (blockedIdStrings.includes(post.user.toString())) {
      return next(createError("Post not found.", 404));
    }

    // Create comment + update post atomically
    const comment = await Comment.create({
      post: postId,
      user: req.user._id,
      text: text.trim(),
      parentCommentId: null,
    });

    await Post.findByIdAndUpdate(postId, {
      $push: { comments: comment._id },
      $inc: { commentCount: 1 },
    });

    await comment.populate("user", "firstName lastName profilePicture avatar");

    // Notify post owner (unless they commented on their own post)
    if (post.user.toString() !== req.user._id.toString()) {
      const commentNotif = await Notification.create({
        userTo: post.user,
        userFrom: req.user._id,
        type: "comment",
        entityId: comment._id,
      });

      // Live push — silently no-ops if post owner is offline
      emitToUser(post.user.toString(), "new_notification", {
        type: "comment",
        userFrom: {
          _id: req.user._id,
          firstName: req.user.firstName,
          lastName: req.user.lastName,
        },
        entityId: comment._id,
        notificationId: commentNotif._id,
      });
    }

    res.status(201).json({
      success: true,
      message: "Comment added successfully.",
      data: { comment },
    });
  } catch (error) {
    next(error);
  }
};

// ─── REPLY TO COMMENT ─────────────────────────────────────────────────────────
/**
 * POST /api/v1/posts/:postId/comments/:commentId/reply
 * Creates a reply to an existing top-level comment.
 *
 * Notification logic:
 *   - Notifies the COMMENT AUTHOR (not the post owner) since they are being replied to.
 *   - If reply author IS the comment author, no notification is sent.
 */
export const replyToComment = async (req, res, next) => {
  try {
    const { postId, commentId } = req.params;
    const { text } = req.body;

    if (!isValidObjectId(postId)) {
      return next(createError("Invalid post ID.", 400));
    }
    if (!isValidObjectId(commentId)) {
      return next(createError("Invalid comment ID.", 400));
    }

    if (!text || !text.trim()) {
      return next(createError("Reply text is required.", 400));
    }

    const [post, parentComment] = await Promise.all([
      Post.findById(postId).lean(),
      Comment.findById(commentId).lean(),
    ]);

    if (!post) return next(createError("Post not found.", 404));
    if (!parentComment) return next(createError("Comment not found.", 404));

    // Ensure comment belongs to this post
    if (parentComment.post.toString() !== postId) {
      return next(
        createError("Comment does not belong to this post.", 400)
      );
    }

    // Prevent replying to a reply (one level of nesting only)
    if (parentComment.parentCommentId) {
      return next(
        createError(
          "You cannot reply to a reply. Replies are limited to one level of nesting.",
          400
        )
      );
    }

    // Block check
    const { blockedIdStrings } = await getBlockContext(req.user._id.toString());
    if (blockedIdStrings.includes(post.user.toString())) {
      return next(createError("Post not found.", 404));
    }

    const reply = await Comment.create({
      post: postId,
      user: req.user._id,
      text: text.trim(),
      parentCommentId: commentId,
    });

    // Increment comment count on post
    await Post.findByIdAndUpdate(postId, { $inc: { commentCount: 1 } });

    await reply.populate("user", "firstName lastName profilePicture avatar");

    // ── Notification: notify COMMENT AUTHOR about the reply ───────────────────────
    // This is separate from the 'comment' notification (which goes to POST AUTHOR).
    // Path: reply author ≠ comment author → notify comment author.
    const commentAuthorId = parentComment.user.toString();
    if (commentAuthorId !== req.user._id.toString()) {
      const replyNotif = await Notification.create({
        userTo: parentComment.user,
        userFrom: req.user._id,
        type: "comment",       // reuse 'comment' type; entity is the reply
        entityId: reply._id,
      });

      // Live push — silently no-ops if comment author is offline
      emitToUser(commentAuthorId, "new_notification", {
        type: "comment",
        userFrom: {
          _id: req.user._id,
          firstName: req.user.firstName,
          lastName: req.user.lastName,
        },
        entityId: reply._id,
        notificationId: replyNotif._id,
      });
    }

    res.status(201).json({
      success: true,
      message: "Reply added successfully.",
      data: { reply },
    });
  } catch (error) {
    next(error);
  }
};

// ─── DELETE COMMENT ────────────────────────────────────────────────────────────
/**
 * DELETE /api/v1/posts/:postId/comments/:commentId
 * Deletes a comment (or marks it as soft-deleted if it has replies).
 * Allowed by: comment author OR post owner.
 */
export const deleteComment = async (req, res, next) => {
  try {
    const { postId, commentId } = req.params;

    if (!isValidObjectId(postId)) {
      return next(createError("Invalid post ID.", 400));
    }
    if (!isValidObjectId(commentId)) {
      return next(createError("Invalid comment ID.", 400));
    }

    const [post, comment] = await Promise.all([
      Post.findById(postId),
      Comment.findById(commentId),
    ]);

    if (!post) return next(createError("Post not found.", 404));
    if (!comment) return next(createError("Comment not found.", 404));

    const requesterId = req.user._id.toString();
    const isCommentAuthor = comment.user.toString() === requesterId;
    const isPostOwner = post.user.toString() === requesterId;

    if (!isCommentAuthor && !isPostOwner) {
      return next(
        createError(
          "Forbidden. Only the comment author or post owner can delete this comment.",
          403
        )
      );
    }

    // Check if this comment has any replies
    const replyCount = await Comment.countDocuments({ parentCommentId: commentId });

    if (replyCount > 0) {
      // Soft delete: preserve thread structure but hide content
      comment.isDeleted = true;
      comment.text = "[This comment has been deleted]";
      await comment.save();
    } else {
      // Hard delete: no replies, safe to remove
      await comment.deleteOne();
      // Remove reference from Post.comments array
      await Post.findByIdAndUpdate(postId, {
        $pull: { comments: comment._id },
        $inc: { commentCount: -1 },
      });
    }

    res.status(200).json({
      success: true,
      message: "Comment deleted successfully.",
      data: null,
    });
  } catch (error) {
    next(error);
  }
};
