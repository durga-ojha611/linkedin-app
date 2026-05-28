import express from "express";
import { protect } from "../middleware/authMiddleware.js";
import { toggleFollow, profileSearch } from "../controllers/userController.js";

const router = express.Router();

router.use(protect);

/**
 * @route   GET /api/v1/users/search
 * @desc    Profile search
 */
router.route("/search").get(profileSearch);

/**
 * @route   POST /api/v1/users/:id/follow
 * @desc    Toggle follow/unfollow a user
 */
router.route("/:id/follow").post(toggleFollow);

export default router;
