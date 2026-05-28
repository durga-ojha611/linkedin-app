import mongoose from "mongoose";

/**
 * Supported reaction types — mirrors LinkedIn's 7 reactions.
 * Exported so controllers and routes can reference this constant.
 */
export const REACTION_TYPES = [
  "like",
  "celebrate",
  "support",
  "funny",
  "love",
  "insightful",
  "curious",
];

/**
 * Reaction sub-schema — embedded in Post and Comment.
 * One document per user per post/comment (enforced at controller level).
 */
const reactionSchema = new mongoose.Schema(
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
  { _id: false } // No separate _id needed; user uniqueness enforced in controller
);

/**
 * Post Schema — Represents a feed post.
 *
 * Phase 3 Changes:
 *   - `likes` replaced by `reactions[]` (7 types).
 *   - `originalPost` ref for reposts/shares.
 *   - `shareCount` tracks how many times this post has been shared.
 *   - `commentCount` denormalized counter (avoids counting Comment docs on every feed load).
 */
const postSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: [true, "Post must belong to a user"],
    },

    text: {
      type: String,
      trim: true,
      maxlength: [3000, "Post text cannot exceed 3000 characters"],
    },

    mediaUrls: { type: [String], default: [] },
    mediaType: {
      type: String,
      enum: ["image", "video", "none"],
      default: "none",
    },

    /**
     * Reactions array — replaces simple likes.
     * Enforced uniqueness per user at the controller level using $elemMatch.
     */
    reactions: {
      type: [reactionSchema],
      default: [],
    },

    /**
     * Comment ObjectId refs — kept for O(1) "has comments?" checks.
     * The Comment collection is the source of truth for comment content.
     */
    comments: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Comment",
      },
    ],

    /**
     * Denormalized comment count for feed display performance.
     * Incremented/decremented in comment add/delete controllers.
     */
    commentCount: {
      type: Number,
      default: 0,
    },

    /**
     * originalPost: Set when this post is a repost/share of another post.
     * If null, this is an original post.
     */
    originalPost: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Post",
      default: null,
    },

    /**
     * isRepost: Flag to distinguish standard shares from straight reposts.
     */
    isRepost: {
      type: Boolean,
      default: false,
    },

    /**
     * repostedBy: Tracks unique users who have reposted this post.
     */
    repostedBy: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
      },
    ],

    /**
     * shareCount: Number of times this post has been shared/reposted.
     * Incremented atomically when sharePost is called.
     */
    shareCount: {
      type: Number,
      default: 0,
    },
  },
  {
    timestamps: true,
    toJSON: { virtuals: true },
    toObject: { virtuals: true },
  }
);

// Virtuals for reaction/comment counts
postSchema.virtual("reactionCount").get(function () {
  return this.reactions?.length ?? 0;
});

postSchema.index({ user: 1, createdAt: -1 });
postSchema.index({ createdAt: -1 });
postSchema.index({ originalPost: 1 });

// Full-text search on post content
postSchema.index({ text: "text" });

const Post = mongoose.model("Post", postSchema);

export default Post;
