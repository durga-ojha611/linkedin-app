import express from "express";
import rateLimit from "express-rate-limit";
import { registerUser, loginUser, getMe } from "../controllers/authController.js";
import { protect } from "../middleware/authMiddleware.js";

const router = express.Router();

// ─── Auth-Specific Rate Limiter ────────────────────────────────────────────────
/**
 * Stricter rate limit for auth endpoints to prevent:
 *   - Brute-force login attacks
 *   - Registration spam / account farming
 *
 * Allows 10 requests per 15 minutes per IP on auth routes.
 * This is applied ON TOP of the global rate limiter in server.js.
 */
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 10,                   // Max 10 login/register attempts per window
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message:
      "Too many authentication attempts from this IP. Please try again after 15 minutes.",
  },
  skipSuccessfulRequests: true, // Don't count successful logins against the limit
});

// ─── Public Routes ─────────────────────────────────────────────────────────────

/**
 * @route   POST /api/v1/auth/register
 * @desc    Register a new user + create empty Profile
 * @access  Public
 * @body    { firstName, lastName, email, password }
 */
router.post("/register", authLimiter, registerUser);

/**
 * @route   POST /api/v1/auth/login
 * @desc    Login and receive a JWT
 * @access  Public
 * @body    { email, password }
 */
router.post("/login", authLimiter, loginUser);

// ─── Protected Routes ──────────────────────────────────────────────────────────

/**
 * @route   GET /api/v1/auth/me
 * @desc    Get the currently authenticated user's data
 * @access  Private (requires Bearer token)
 */
router.get("/me", protect, getMe);

export default router;
