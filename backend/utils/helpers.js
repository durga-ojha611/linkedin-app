import mongoose from "mongoose";
import User from "../models/User.js";

/**
 * Utility: getBlockContext
 *
 * Returns the combined set of blocked user IDs for the requesting user:
 *   - Users that the requester has explicitly blocked (blockList)
 *   - Users who have blocked the requester (reverse-block)
 *
 * Usage: spread into $nin arrays to exclude blocked parties from any query.
 *
 * @param {string} userId - The requesting user's MongoDB ObjectId string
 * @returns {{ blockedIds: mongoose.Types.ObjectId[], blockedIdStrings: string[] }}
 */
export const getBlockContext = async (userId) => {
  const userObjectId = new mongoose.Types.ObjectId(userId);

  // Run both lookups in parallel for performance
  const [me, blockedByOthers] = await Promise.all([
    // My block list
    User.findById(userObjectId).select("blockList").lean(),
    // Who has blocked me?
    User.find({ blockList: userObjectId }).select("_id").lean(),
  ]);

  const blockedByMe = me?.blockList ?? [];
  const blockedByOthersIds = blockedByOthers.map((u) => u._id);

  // Merge + deduplicate as ObjectId objects
  const combined = [
    ...new Map(
      [...blockedByMe, ...blockedByOthersIds].map((id) => [
        id.toString(),
        id,
      ])
    ).values(),
  ];

  return {
    blockedIds: combined, // mongoose.Types.ObjectId[] — use in $nin with ObjectIds
    blockedIdStrings: combined.map((id) => id.toString()), // string[] — use for .toString() comparisons
  };
};

/**
 * Utility: isValidObjectId
 * Guards against invalid MongoDB ObjectId strings crashing queries.
 *
 * @param {string} id
 * @returns {boolean}
 */
export const isValidObjectId = (id) => mongoose.Types.ObjectId.isValid(id);

/**
 * Utility: createError
 * Creates a structured error with a status code for the global error handler.
 *
 * @param {string} message
 * @param {number} statusCode
 * @returns {Error}
 */
export const createError = (message, statusCode = 500) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
};

/**
 * Utility: generateVanityUrl
 * Generates a URL-safe slug from a user's name + short random suffix.
 * Ensures uniqueness should be verified at controller level.
 *
 * @param {string} firstName
 * @param {string} lastName
 * @returns {string}
 */
export const generateVanityUrl = (firstName, lastName) => {
  const base = `${firstName}-${lastName}`
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, "")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
  const suffix = Math.random().toString(36).substring(2, 7); // 5-char random alphanumeric
  return `${base}-${suffix}`;
};

/**
 * Utility: paginationOptions
 * Parses and validates page/limit query parameters.
 *
 * @param {object} query - Express req.query
 * @returns {{ page: number, limit: number, skip: number }}
 */
export const paginationOptions = (query) => {
  const page = Math.max(1, parseInt(query.page) || 1);
  const limit = Math.min(50, Math.max(1, parseInt(query.limit) || 10));
  const skip = (page - 1) * limit;
  return { page, limit, skip };
};
