import jwt from "jsonwebtoken";
import User from "../models/User.js";

/**
 * protect — JWT Authentication Middleware
 *
 * Extracts and verifies the JWT from the `Authorization: Bearer <token>` header.
 * On success: attaches `req.user` (the full user document, without password) for downstream use.
 * On failure: calls next() with a structured error object for the global error handler.
 *
 * Usage:
 *   router.get("/me", protect, getMe);
 *   router.put("/profile", protect, updateProfile);
 */
const protect = async (req, res, next) => {
  try {
    let token;

    // ── Step 1: Extract Token ──────────────────────────────────────────────────
    const authHeader = req.headers.authorization;

    if (authHeader && authHeader.startsWith("Bearer ")) {
      token = authHeader.split(" ")[1]; // "Bearer <token>" → "<token>"
    }

    if (!token) {
      const error = new Error(
        "Access denied. No token provided. Please log in."
      );
      error.statusCode = 401;
      return next(error);
    }

    // ── Step 2: Verify Token ───────────────────────────────────────────────────
    // jwt.verify throws JsonWebTokenError or TokenExpiredError on failure
    // — both are caught by the global error handler in server.js
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    // decoded = { id: "...", iat: ..., exp: ... }

    // ── Step 3: Confirm User Still Exists ─────────────────────────────────────
    // Critical: token could be valid but user may have been deleted after issuance.
    // Note: password is excluded via `select: false` on the User schema — safe to attach.
    const currentUser = await User.findById(decoded.id).select("-password");

    if (!currentUser) {
      const error = new Error(
        "The user belonging to this token no longer exists."
      );
      error.statusCode = 401;
      return next(error);
    }

    // ── Step 4: Attach User to Request ────────────────────────────────────────
    // Downstream controllers access req.user.id, req.user.email, etc.
    req.user = currentUser;
    next();
  } catch (error) {
    // JsonWebTokenError & TokenExpiredError handled by global error handler
    next(error);
  }
};

export { protect };
