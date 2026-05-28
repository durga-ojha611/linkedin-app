import User from "../models/User.js";
import Profile from "../models/Profile.js";
import Post from "../models/Post.js";
import { getBlockContext, createError, paginationOptions } from "../utils/helpers.js";

/**
 * Global Search Controller
 *
 * GET /api/v1/search?q=<query>&type=<users|posts|all>&page=1&limit=10
 *
 * Searches across:
 *   1. Users — by firstName + lastName (regex match) AND profile headline ($text).
 *   2. Posts — by text content ($text index).
 *
 * Block Filtering:
 *   - Excluded from ALL results: users in the requester's block list,
 *     users who have blocked the requester, and their content.
 *
 * Query params:
 *   - q      (required) — search term, min 2 chars
 *   - type   (optional) — 'users' | 'posts' | 'all' (default: 'all')
 *   - page   (optional) — default 1
 *   - limit  (optional) — default 10, max 50
 */
export const globalSearch = async (req, res, next) => {
  try {
    const { q, type = "all" } = req.query;
    const { page, limit, skip } = paginationOptions(req.query);

    // ── Input Validation ────────────────────────────────────────────────────
    if (!q || typeof q !== "string" || q.trim().length < 2) {
      return next(
        createError("Search query must be at least 2 characters.", 400)
      );
    }

    const validTypes = ["users", "posts", "all"];
    if (!validTypes.includes(type)) {
      return next(
        createError(`Invalid search type. Must be one of: ${validTypes.join(", ")}.`, 400)
      );
    }

    const searchTerm = q.trim();

    // ── Block Context ───────────────────────────────────────────────────────
    const { blockedIds } = await getBlockContext(req.user._id.toString());
    const selfId = req.user._id;
    // Combine blocked + self for exclusion
    const excludedUserIds = [selfId, ...blockedIds];

    // ── Run searches in parallel ────────────────────────────────────────────
    const searches = {};

    if (type === "users" || type === "all") {
      /**
       * User search strategy:
       *   1. Regex on full name (firstName + lastName concat) — handles partial names.
       *   2. Also search Profile.headline via $text index.
       *   We do it in two parallel queries and merge-deduplicate results.
       */

      // Build a case-insensitive regex for the search term
      const nameRegex = new RegExp(searchTerm.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");

      // Query 1: Match by name fields directly on User
      const usersByNamePromise = User.find({
        _id: { $nin: excludedUserIds },
        $or: [
          { firstName: nameRegex },
          { lastName: nameRegex },
        ],
      })
        .select("firstName lastName")
        .populate({
          path: "profile",
          select: "headline profilePicture vanityUrl location",
        })
        .limit(limit)
        .lean();

      // Query 2: Match by headline on Profile, then populate user
      const profilesByHeadlinePromise = Profile.find({
        user: { $nin: excludedUserIds },
        headline: nameRegex,
      })
        .select("user headline profilePicture vanityUrl location")
        .populate("user", "firstName lastName")
        .limit(limit)
        .lean();

      const [usersByName, profilesByHeadline] = await Promise.all([
        usersByNamePromise,
        profilesByHeadlinePromise,
      ]);

      // Normalize Profile results into User shape
      const normalizedFromProfile = profilesByHeadline
        .filter((p) => p.user) // Guard against orphaned profiles
        .map((p) => ({
          _id: p.user._id,
          firstName: p.user.firstName,
          lastName: p.user.lastName,
          profile: {
            headline: p.headline,
            profilePicture: p.profilePicture,
            vanityUrl: p.vanityUrl,
            location: p.location,
          },
        }));

      // Merge and deduplicate by user _id
      const seen = new Set();
      const mergedUsers = [...usersByName, ...normalizedFromProfile].filter((u) => {
        const id = u._id.toString();
        if (seen.has(id)) return false;
        seen.add(id);
        return true;
      });

      searches.users = mergedUsers.slice(0, limit);
    }

    if (type === "posts" || type === "all") {
      /**
       * Post search strategy:
       *   Use MongoDB $text index on Post.text for fast full-text search.
       *   Sort by text score (relevance) + exclude blocked users' posts.
       *
       * Requires the text index: db.posts.createIndex({ text: "text" })
       * (documented in INDEXES.md)
       */
      const postFilter = {
        user: { $nin: excludedUserIds },
        $text: { $search: searchTerm },
      };

      const postResults = await Post.find(postFilter, {
        score: { $meta: "textScore" }, // Text relevance score
      })
        .populate({
          path: "user",
          select: "firstName lastName",
          populate: { path: "profile", select: "profilePicture vanityUrl headline" },
        })
        .sort({ score: { $meta: "textScore" }, createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean();

      searches.posts = postResults;
    }

    // Build response
    const responseData =
      type === "users"
        ? { users: searches.users, totalUsers: searches.users.length }
        : type === "posts"
        ? { posts: searches.posts, totalPosts: searches.posts.length }
        : {
            users: searches.users,
            posts: searches.posts,
            totalUsers: searches.users.length,
            totalPosts: searches.posts.length,
          };

    res.status(200).json({
      success: true,
      message: `Search results for "${searchTerm}".`,
      data: {
        query: searchTerm,
        type,
        ...responseData,
        pagination: { page, limit },
      },
    });
  } catch (error) {
    // MongoDB $text search throws if text index doesn't exist
    if (error.code === 27) {
      return next(
        createError(
          "Full-text search index not found. Please ensure text indexes are created (see INDEXES.md).",
          500
        )
      );
    }
    next(error);
  }
};
