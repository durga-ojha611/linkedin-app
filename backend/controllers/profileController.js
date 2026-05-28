import mongoose from "mongoose";
import User from "../models/User.js";
import Profile from "../models/Profile.js";
import {
  getBlockContext,
  isValidObjectId,
  createError,
  generateVanityUrl,
  paginationOptions,
} from "../utils/helpers.js";

// ─── GET /api/v1/profile/me ────────────────────────────────────────────────────
/**
 * Returns the full profile of the currently authenticated user.
 */
export const getMe = async (req, res, next) => {
  try {
    const profile = await Profile.findOne({ user: req.user._id }).populate(
      "user",
      "firstName lastName email createdAt"
    );

    if (!profile) {
      return next(createError("Profile not found for this user.", 404));
    }

    res.status(200).json({
      success: true,
      message: "Profile fetched successfully.",
      data: { profile },
    });
  } catch (error) {
    next(error);
  }
};

// ─── GET /api/v1/profile ──────────────────────────────────────────────────────
/**
 * Returns a paginated list of all profiles, excluding blocked users.
 */
export const getAllProfiles = async (req, res, next) => {
  try {
    const { blockedIds } = await getBlockContext(req.user._id.toString());
    const { page, limit, skip } = paginationOptions(req.query);

    // Get all user IDs to exclude (blocked + self)
    const excludedUserIds = [req.user._id, ...blockedIds];

    const [profiles, total] = await Promise.all([
      Profile.find({ user: { $nin: excludedUserIds } })
        .populate("user", "firstName lastName")
        .select("headline profilePicture location vanityUrl skills")
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      Profile.countDocuments({ user: { $nin: excludedUserIds } }),
    ]);

    res.status(200).json({
      success: true,
      message: "Profiles fetched successfully.",
      data: {
        profiles,
        pagination: { total, page, limit, pages: Math.ceil(total / limit) },
      },
    });
  } catch (error) {
    next(error);
  }
};

// ─── GET /api/v1/profile/:vanityUrl ───────────────────────────────────────────
/**
 * Fetch a public profile by its vanity URL slug (e.g., /in/john-doe-abc12).
 * Respects block lists — blocked users cannot view each other's profiles.
 */
export const getProfileByVanityUrl = async (req, res, next) => {
  try {
    const { vanityUrl } = req.params;

    if (!vanityUrl || typeof vanityUrl !== "string") {
      return next(createError("Invalid vanity URL.", 400));
    }

    const isObjectId = isValidObjectId(vanityUrl);
    
    let query = { vanityUrl: vanityUrl.toLowerCase().trim() };
    if (isObjectId) {
      query = { $or: [{ vanityUrl: vanityUrl.toLowerCase().trim() }, { user: vanityUrl }] };
    }

    const profile = await Profile.findOne(query)
      .populate("user", "firstName lastName createdAt")
      .lean();

    if (!profile) {
      return next(createError("Profile not found.", 404));
    }

    // ── Block Check ─────────────────────────────────────────────────────────
    const profileOwnerId = profile.user._id.toString();
    const requesterId = req.user._id.toString();

    if (profileOwnerId !== requesterId) {
      const { blockedIdStrings } = await getBlockContext(requesterId);

      if (blockedIdStrings.includes(profileOwnerId)) {
        // Return 404 to not reveal that the profile exists (privacy)
        return next(createError("Profile not found.", 404));
      }
    }

    let connectionStatus = "none";
    let isFollowing = false;

    if (profileOwnerId !== requesterId) {
      const currentUser = await User.findById(requesterId).select("following");
      if (currentUser?.following?.some(id => id.toString() === profileOwnerId)) {
        isFollowing = true;
      }

      // We dynamically import ConnectionRequest here since profileController handles it
      const ConnectionRequest = (await import("../models/ConnectionRequest.js")).default;
      
      const connection = await ConnectionRequest.findOne({
        $or: [
          { sender: requesterId, receiver: profileOwnerId },
          { sender: profileOwnerId, receiver: requesterId },
        ]
      });
      if (connection) {
        connectionStatus = connection.status;
      }
    }

    res.status(200).json({
      success: true,
      message: "Profile fetched successfully.",
      data: { profile, connectionStatus, isFollowing },
    });
  } catch (error) {
    next(error);
  }
};

// ─── PUT /api/v1/profile ──────────────────────────────────────────────────────
/**
 * Upsert the authenticated user's profile.
 * Supports all extended fields: headline, about, skills, experience, education,
 * certifications, projects, languages, volunteerExperience, featuredSection, openToWork.
 *
 * Uses findOneAndUpdate with upsert:true so it works even if profile was somehow
 * not created at registration.
 */
export const upsertProfile = async (req, res, next) => {
  try {
    // Whitelist of updatable top-level fields — prevents mass assignment
    const allowedFields = [
      "headline",
      "about",
      "profilePicture",
      "bannerImage",
      "location",
      "website",
      "skills",
      "experience",
      "education",
      "certifications",
      "projects",
      "languages",
      "volunteerExperience",
      "featuredSection",
      "openToWork",
      "vanityUrl",
    ];

    const updates = {};
    for (const field of allowedFields) {
      if (req.body[field] !== undefined) {
        updates[field] = req.body[field];
      }
    }

    if (Object.keys(updates).length === 0) {
      return next(createError("No valid fields provided for update.", 400));
    }

    // ── Vanity URL uniqueness check ──────────────────────────────────────────
    if (updates.vanityUrl) {
      const slug = updates.vanityUrl.toLowerCase().trim();

      // Validate format
      if (!/^[a-z0-9-]+$/.test(slug)) {
        return next(
          createError(
            "Vanity URL can only contain lowercase letters, numbers, and hyphens.",
            400
          )
        );
      }

      const existing = await Profile.findOne({ vanityUrl: slug });
      if (existing && existing.user.toString() !== req.user._id.toString()) {
        return next(
          createError(
            "This vanity URL is already taken. Please choose another.",
            409
          )
        );
      }
      updates.vanityUrl = slug;
    }

    const profile = await Profile.findOneAndUpdate(
      { user: req.user._id },
      { $set: updates },
      {
        new: true,       // Return updated document
        upsert: true,    // Create if doesn't exist
        runValidators: true,
      }
    ).populate("user", "firstName lastName email");

    // Sync profilePicture to User model if it was updated
    if (updates.profilePicture !== undefined) {
      await User.findByIdAndUpdate(req.user._id, { profilePicture: updates.profilePicture });
    }

    res.status(200).json({
      success: true,
      message: "Profile updated successfully.",
      data: { profile },
    });
  } catch (error) {
    next(error);
  }
};

// ─── POST /api/v1/profile/:userId/view ────────────────────────────────────────
/**
 * Track a profile view.
 *   - Increments the profileViews counter.
 *   - Logs the viewer's ID in viewHistory (null if anonymous/not-logged-in).
 *   - Profile owners viewing their own profile are NOT tracked.
 *   - Blocked users are NOT tracked.
 *   - viewHistory is pruned to last 90 days and capped at 500 entries.
 */
export const trackProfileView = async (req, res, next) => {
  try {
    const { userId } = req.params;

    if (!isValidObjectId(userId)) {
      return next(createError("Invalid user ID.", 400));
    }

    const targetId = userId;
    const viewerId = req.user._id.toString();

    // Don't track self-views
    if (targetId === viewerId) {
      return res.status(200).json({
        success: true,
        message: "Self-view not tracked.",
        data: null,
      });
    }

    // ── Block Check ─────────────────────────────────────────────────────────
    const { blockedIdStrings } = await getBlockContext(viewerId);
    if (blockedIdStrings.includes(targetId)) {
      return next(createError("Profile not found.", 404));
    }

    const profile = await Profile.findOne({ user: targetId });
    if (!profile) {
      return next(createError("Profile not found.", 404));
    }

    // ── Prune view history: keep only last 90 days ──────────────────────────
    const ninetyDaysAgo = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000);
    const prunedHistory = (profile.viewHistory || [])
      .filter((v) => v.viewedAt > ninetyDaysAgo)
      .slice(-499); // Keep at most 499 so the new entry brings it to 500

    profile.viewHistory = [
      ...prunedHistory,
      {
        viewer: new mongoose.Types.ObjectId(viewerId),
        viewedAt: new Date(),
      },
    ];
    profile.profileViews = (profile.profileViews || 0) + 1;

    await profile.save();

    res.status(200).json({
      success: true,
      message: "Profile view tracked.",
      data: { profileViews: profile.profileViews },
    });
  } catch (error) {
    next(error);
  }
};

// ─── POST /api/v1/profile/block/:userIdToBlock ────────────────────────────────
/**
 * Block a user.
 *   - Adds userIdToBlock to current user's blockList.
 *   - Idempotent: blocking an already-blocked user does nothing.
 *   - Cannot block yourself.
 */
export const blockUser = async (req, res, next) => {
  try {
    const { userIdToBlock } = req.params;

    if (!isValidObjectId(userIdToBlock)) {
      return next(createError("Invalid user ID.", 400));
    }

    if (userIdToBlock === req.user._id.toString()) {
      return next(createError("You cannot block yourself.", 400));
    }

    // Verify target user exists
    const targetExists = await User.exists({ _id: userIdToBlock });
    if (!targetExists) {
      return next(createError("User not found.", 404));
    }

    // $addToSet is idempotent — won't create duplicates
    await User.findByIdAndUpdate(req.user._id, {
      $addToSet: { blockList: new mongoose.Types.ObjectId(userIdToBlock) },
    });

    res.status(200).json({
      success: true,
      message: "User blocked successfully.",
      data: null,
    });
  } catch (error) {
    next(error);
  }
};

// ─── DELETE /api/v1/profile/block/:userIdToUnblock ───────────────────────────
/**
 * Unblock a user.
 *   - Removes userIdToUnblock from current user's blockList.
 *   - Idempotent: unblocking a non-blocked user does nothing.
 */
export const unblockUser = async (req, res, next) => {
  try {
    const { userIdToUnblock } = req.params;

    if (!isValidObjectId(userIdToUnblock)) {
      return next(createError("Invalid user ID.", 400));
    }

    await User.findByIdAndUpdate(req.user._id, {
      $pull: { blockList: new mongoose.Types.ObjectId(userIdToUnblock) },
    });

    res.status(200).json({
      success: true,
      message: "User unblocked successfully.",
      data: null,
    });
  } catch (error) {
    next(error);
  }
};
