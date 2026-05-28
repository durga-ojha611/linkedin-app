import express from "express";
import { protect } from "../middleware/authMiddleware.js";
import { uploadMedia } from "../middleware/uploadMiddleware.js";
import {
  createPost,
  getAllPosts,
  getPostById,
  updatePost,
  deletePost,
  handleReaction,
  sharePost,
  repostPost,
  getComments,
  addComment,
  replyToComment,
  deleteComment,
} from "../controllers/postController.js";

const router = express.Router();

// All post routes require authentication
router.use(protect);

// ── Posts CRUD ────────────────────────────────────────────────────────────────
/**
 * @route   GET  /api/v1/posts         - Paginated feed
 * @route   POST /api/v1/posts         - Create new post
 */
router.route("/").get(getAllPosts).post(uploadMedia.array("files", 5), createPost);

/**
 * @route   GET    /api/v1/posts/:postId  - Get single post
 * @route   PUT    /api/v1/posts/:postId  - Update post text (owner only)
 * @route   DELETE /api/v1/posts/:postId  - Delete post + comments (owner only)
 */
router.route("/:postId").get(getPostById).put(updatePost).delete(deletePost);

// ── Reactions ─────────────────────────────────────────────────────────────────
/**
 * @route   POST /api/v1/posts/:postId/react
 * @body    { type: 'like'|'celebrate'|'support'|'funny'|'love'|'insightful'|'curious' }
 */
router.post("/:postId/react", handleReaction); // Use specific verb

// ── Sharing / Reposting ─────────────────────────────────────────────────────────
router.post("/:postId/share", sharePost);
router.post("/:postId/repost", repostPost);

// ── Comments ──────────────────────────────────────────────────────────────────
/**
 * @route   GET  /api/v1/posts/:postId/comments
 * @route   POST /api/v1/posts/:postId/comments
 * @body    { text: string }
 */
router.route("/:postId/comments").get(getComments).post(addComment);

/**
 * @route   POST   /api/v1/posts/:postId/comments/:commentId/reply
 * @route   DELETE /api/v1/posts/:postId/comments/:commentId
 */
router.post("/:postId/comments/:commentId/reply", replyToComment);
router.delete("/:postId/comments/:commentId", deleteComment);

export default router;
