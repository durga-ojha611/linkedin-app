import express from "express";
import { protect } from "../middleware/authMiddleware.js";
import {
  getMe,
  getAllProfiles,
  getProfileByVanityUrl,
  upsertProfile,
  trackProfileView,
  blockUser,
  unblockUser,
} from "../controllers/profileController.js";

const router = express.Router();

// All profile routes require authentication
router.use(protect);

// ── Current User ──────────────────────────────────────────────────────────────
/**
 * @route   GET /api/v1/profile/me
 * @desc    Get own full profile
 * @access  Private
 */
router.get("/me", getMe);

/**
 * @route   PUT /api/v1/profile
 * @desc    Create or update authenticated user's profile
 * @access  Private
 * @body    { headline, about, skills[], experience[], education[], certifications[],
 *            projects[], languages[], volunteerExperience[], featuredSection[],
 *            openToWork{}, vanityUrl }
 */
router.put("/", upsertProfile);

// ── Browse Profiles ───────────────────────────────────────────────────────────
/**
 * @route   GET /api/v1/profile
 * @desc    Get all profiles (paginated, block-filtered)
 * @access  Private
 * @query   page, limit
 */
router.get("/", getAllProfiles);

/**
 * @route   GET /api/v1/profile/url/:vanityUrl
 * @desc    Get a public profile by vanity URL slug
 * @access  Private
 */
router.get("/url/:vanityUrl", getProfileByVanityUrl);

// ── Profile Views ─────────────────────────────────────────────────────────────
/**
 * @route   POST /api/v1/profile/:userId/view
 * @desc    Track a profile view (logged-in viewer)
 * @access  Private
 */
router.post("/:userId/view", trackProfileView);

// ── Block / Unblock ───────────────────────────────────────────────────────────
/**
 * @route   POST /api/v1/profile/block/:userIdToBlock
 * @desc    Block a user
 * @access  Private
 */
router.post("/block/:userIdToBlock", blockUser);

/**
 * @route   DELETE /api/v1/profile/block/:userIdToUnblock
 * @desc    Unblock a user
 * @access  Private
 */
router.delete("/block/:userIdToUnblock", unblockUser);

export default router;
