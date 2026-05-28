import User from "../models/User.js";
import { isValidObjectId, createError } from "../utils/helpers.js";

/**
 * POST /api/v1/users/:id/follow
 * Toggle follow/unfollow for a user
 */
export const toggleFollow = async (req, res, next) => {
  try {
    const targetUserId = req.params.id;
    const currentUserId = req.user._id;

    if (!isValidObjectId(targetUserId)) {
      return next(createError("Invalid user ID.", 400));
    }

    if (targetUserId === currentUserId.toString()) {
      return next(createError("You cannot follow yourself.", 400));
    }

    const targetUser = await User.findById(targetUserId);
    if (!targetUser) {
      return next(createError("User not found.", 404));
    }

    const currentUser = await User.findById(currentUserId);

    const isFollowing = currentUser.following.includes(targetUserId);

    if (isFollowing) {
      // Unfollow
      await User.findByIdAndUpdate(currentUserId, {
        $pull: { following: targetUserId },
      });
      await User.findByIdAndUpdate(targetUserId, {
        $pull: { followers: currentUserId },
      });
      
      res.status(200).json({
        success: true,
        message: "Successfully unfollowed user.",
        data: { isFollowing: false },
      });
    } else {
      // Follow
      await User.findByIdAndUpdate(currentUserId, {
        $addToSet: { following: targetUserId },
      });
      await User.findByIdAndUpdate(targetUserId, {
        $addToSet: { followers: currentUserId },
      });

      res.status(200).json({
        success: true,
        message: "Successfully followed user.",
        data: { isFollowing: true },
      });
    }
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/v1/users/search
 * Profile search returning user cards
 */
export const profileSearch = async (req, res, next) => {
  try {
    const { username } = req.query;
    if (!username || typeof username !== "string" || username.trim().length < 1) {
      return res.status(200).json({ success: true, data: [] });
    }

    const searchTerms = username.trim().split(/\s+/);
    
    // Create a dynamic $or for each term so that "John Doe" requires 
    // both "John" and "Doe" to match either firstName or lastName.
    const andConditions = searchTerms.map((term) => {
      const regex = new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
      return {
        $or: [{ firstName: regex }, { lastName: regex }],
      };
    });

    const users = await User.find({ $and: andConditions })
      .select("firstName lastName profilePicture profile")
      .populate({ path: "profile", select: "headline vanityUrl" })
      .lean();

    res.status(200).json({ success: true, data: users });
  } catch (error) {
    next(error);
  }
};

