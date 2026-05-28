import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import User from "../models/User.js";
import Profile from "../models/Profile.js";

// ─── Helper: Generate JWT ──────────────────────────────────────────────────────
/**
 * Generates a signed JWT containing the user's MongoDB _id.
 * The token is the ONLY thing stored client-side (stateless auth).
 *
 * @param {string} userId - MongoDB ObjectId as string
 * @returns {string} Signed JWT
 */
const generateToken = (userId) => {
  return jwt.sign(
    { id: userId },
    process.env.JWT_SECRET,
    { expiresIn: process.env.JWT_EXPIRES_IN || "7d" }
  );
};

// ─── Helper: Build Safe User Response ─────────────────────────────────────────
/**
 * Strips sensitive fields before sending user data to the client.
 * Even though password has `select: false`, this is an explicit safety layer.
 *
 * @param {object} user - Mongoose User document
 * @returns {object} Safe user object for API response
 */
const sanitizeUser = (user, profile = null) => {
  const base = {
    _id: user._id,
    firstName: user.firstName,
    lastName: user.lastName,
    email: user.email,
    profile: user.profile, // ObjectId reference to Profile
    createdAt: user.createdAt,
  };
  if (profile) {
    base.headline = profile.headline;
    base.avatar = profile.profilePicture;
    base.profilePicture = profile.profilePicture;
  } else if (user.profilePicture) {
    base.avatar = user.profilePicture;
    base.profilePicture = user.profilePicture;
  }
  return base;
};

// ─── Controller: Register ──────────────────────────────────────────────────────
/**
 * POST /api/v1/auth/register
 *
 * Flow:
 *   1. Validate that email is not already registered.
 *   2. Hash the password with bcrypt (cost factor: 12).
 *   3. Create the User document.
 *   4. Atomically create a linked, empty Profile document.
 *   5. Update User.profile with the new Profile's ObjectId.
 *   6. Return a JWT and the sanitized user object.
 *
 * @param {import('express').Request}  req
 * @param {import('express').Response} res
 * @param {import('express').NextFunction} next
 */
const registerUser = async (req, res, next) => {
  try {
    const { firstName, lastName, email, password } = req.body;

    // ── Input Validation ──────────────────────────────────────────────────────
    if (!firstName || !lastName || !email || !password) {
      const error = new Error(
        "Please provide firstName, lastName, email, and password."
      );
      error.statusCode = 400;
      return next(error);
    }

    // ── Duplicate Email Check ─────────────────────────────────────────────────
    // Mongoose's unique index will also catch this, but checking here gives a
    // cleaner error message before attempting the DB write.
    const existingUser = await User.findOne({ email: email.toLowerCase() });
    if (existingUser) {
      const error = new Error(
        "An account with this email already exists. Please log in."
      );
      error.statusCode = 409;
      return next(error);
    }

    // ── Password Hashing ──────────────────────────────────────────────────────
    // Cost factor 12: ~250ms on modern hardware. Secure against brute force.
    // Never store or log plain-text passwords.
    const salt = await bcrypt.genSalt(12);
    const hashedPassword = await bcrypt.hash(password, salt);

    // ── Create User ───────────────────────────────────────────────────────────
    const user = await User.create({
      firstName,
      lastName,
      email,
      password: hashedPassword,
    });

    // ── Create Linked Empty Profile (SoC Principle) ───────────────────────────
    // A Profile document MUST exist for every User — created atomically at registration.
    // This ensures the 1-to-1 relationship is established from day one.
    const profile = await Profile.create({
      user: user._id,
      // All other fields default to empty strings / empty arrays (see Profile.js)
    });

    // ── Link Profile back to User ─────────────────────────────────────────────
    user.profile = profile._id;
    await user.save();

    // ── Generate Token & Respond ──────────────────────────────────────────────
    const token = generateToken(user._id.toString());

    res.status(201).json({
      success: true,
      message: "Account created successfully.",
      data: {
        token,
        user: sanitizeUser(user, profile),
      },
    });
  } catch (error) {
    next(error); // Passes to global error handler (handles ValidationError, etc.)
  }
};

// ─── Controller: Login ─────────────────────────────────────────────────────────
/**
 * POST /api/v1/auth/login
 *
 * Flow:
 *   1. Find user by email — explicitly re-select password (it has `select: false`).
 *   2. Compare plain-text password against stored bcrypt hash.
 *   3. On success, return a fresh JWT and sanitized user info.
 *
 * Security: We deliberately return the SAME generic error for both "user not found"
 * and "wrong password" to prevent user enumeration attacks.
 *
 * @param {import('express').Request}  req
 * @param {import('express').Response} res
 * @param {import('express').NextFunction} next
 */
const loginUser = async (req, res, next) => {
  try {
    const { email, password } = req.body;

    // ── Input Validation ──────────────────────────────────────────────────────
    if (!email || !password) {
      const error = new Error("Please provide your email and password.");
      error.statusCode = 400;
      return next(error);
    }

    // ── Find User + Re-select Password ────────────────────────────────────────
    // `.select("+password")` overrides the `select: false` on the schema field.
    // We ONLY do this in login — never in any other query.
    const user = await User.findOne({ email: email.toLowerCase() }).select(
      "+password"
    );

    // ── Validate Credentials (anti-enumeration: same error for both failures) ─
    if (!user) {
      const error = new Error("Invalid email or password.");
      error.statusCode = 401;
      return next(error);
    }

    const profile = await Profile.findOne({ user: user._id });

    const isPasswordCorrect = await bcrypt.compare(password, user.password);
    if (!isPasswordCorrect) {
      const error = new Error("Invalid email or password.");
      error.statusCode = 401;
      return next(error);
    }

    // ── Generate Token & Respond ──────────────────────────────────────────────
    const token = generateToken(user._id.toString());

    res.status(200).json({
      success: true,
      message: "Logged in successfully.",
      data: {
        token,
        user: sanitizeUser(user, profile),
      },
    });
  } catch (error) {
    next(error);
  }
};

// ─── Controller: Get Current User ─────────────────────────────────────────────
/**
 * GET /api/v1/auth/me
 * Protected route — requires valid JWT (via `protect` middleware).
 *
 * Returns the currently authenticated user's data.
 * `req.user` is populated by the `protect` middleware.
 *
 * @param {import('express').Request}  req
 * @param {import('express').Response} res
 * @param {import('express').NextFunction} next
 */
const getMe = async (req, res, next) => {
  try {
    const profile = await Profile.findOne({ user: req.user._id });
    res.status(200).json({
      success: true,
      message: "User fetched successfully.",
      data: {
        user: sanitizeUser(req.user, profile),
      },
    });
  } catch (error) {
    next(error);
  }
};

export { registerUser, loginUser, getMe };
