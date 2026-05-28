import express from "express";
import { protect } from "../middleware/authMiddleware.js";
import { globalSearch } from "../controllers/searchController.js";

const router = express.Router();

router.use(protect);

/**
 * @route   GET /api/v1/search
 * @desc    Global search across users and posts
 * @access  Private
 * @query   q (required, min 2 chars), type ('users'|'posts'|'all'), page, limit
 *
 * @example GET /api/v1/search?q=john&type=users&page=1&limit=10
 * @example GET /api/v1/search?q=machine+learning&type=posts
 * @example GET /api/v1/search?q=react+developer&type=all
 */
router.get("/", globalSearch);

export default router;
