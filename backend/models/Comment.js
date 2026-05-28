import mongoose from "mongoose";
import { REACTION_TYPES } from "./Post.js";

/**
 * Comment Schema — Separated from Post to prevent 16MB doc limit.
 *
 * Phase 3 Changes:
 *   - `parentCommentId`: enables one-level nesting (replies to comments).
 *   - `reactions[]`: same 7-type reaction system as posts.
 *   - `isDeleted`: soft-delete flag — preserves thread structure even when
 *     a parent comment is deleted (shows "This comment was deleted").
 */
const commentSchema = new mongoose.Schema(
  {
    post: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Post",
      required: [true, "Comment must belong to a post"],
    },

    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: [true, "Comment must belong to a user"],
    },

    text: {
      type: String,
      required: [true, "Comment text is required"],
      trim: true,
      maxlength: [1200, "Comment cannot exceed 1200 characters"],
    },

    /**
     * parentCommentId: If set, this comment is a reply to another comment.
     * Null = top-level comment. One level of nesting only (replies can't have replies).
     */
    parentCommentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Comment",
      default: null,
    },

    /**
     * Reactions on comments — same 7-type system as posts.
     */
    reactions: {
      type: [
        {
          user: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
          },
          type: {
            type: String,
            enum: REACTION_TYPES,
            required: true,
          },
        },
      ],
      default: [],
    },

    /**
     * Soft delete — when a parent comment is deleted but has replies,
     * we keep the document with isDeleted=true to preserve thread context.
     * The API returns "This comment has been deleted" for isDeleted=true.
     */
    isDeleted: {
      type: Boolean,
      default: false,
    },
  },
  {
    timestamps: true,
    toJSON: { virtuals: true },
    toObject: { virtuals: true },
  }
);

commentSchema.virtual("reactionCount").get(function () {
  return this.reactions?.length ?? 0;
});

// Primary: all top-level comments for a post
commentSchema.index({ post: 1, parentCommentId: 1, createdAt: 1 });

// All replies to a specific comment
commentSchema.index({ parentCommentId: 1, createdAt: 1 });

// All comments by a user
commentSchema.index({ user: 1, createdAt: -1 });

const Comment = mongoose.model("Comment", commentSchema);

export default Comment;
