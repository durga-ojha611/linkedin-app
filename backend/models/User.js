import mongoose from "mongoose";

/**
 * User Schema — Handles ONLY authentication & identity.
 * Professional/profile data lives in the separate `Profile` schema (1-to-1 relationship).
 *
 * SoC Rule: Never store professional data (headline, skills, etc.) here.
 * Phase 3 Addition: blockList for blocking other users.
 */
const userSchema = new mongoose.Schema(
  {
    firstName: {
      type: String,
      required: [true, "First name is required"],
      trim: true,
      maxlength: [50, "First name cannot exceed 50 characters"],
    },

    lastName: {
      type: String,
      required: [true, "Last name is required"],
      trim: true,
      maxlength: [50, "Last name cannot exceed 50 characters"],
    },

    email: {
      type: String,
      required: [true, "Email is required"],
      unique: true,
      lowercase: true,
      trim: true,
      match: [
        /^\w+([.-]?\w+)*@\w+([.-]?\w+)*(\.\w{2,3})+$/,
        "Please enter a valid email address",
      ],
    },

    password: {
      type: String,
      required: [true, "Password is required"],
      minlength: [8, "Password must be at least 8 characters"],
      select: false, // Never return password in queries by default
    },

    /**
     * 1-to-1 reference to Profile.
     * Populated lazily — not embedded, to maintain SoC and avoid document bloat.
     */
    profile: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Profile",
    },

    /**
     * Denormalized profile picture for quick access without populating Profile.
     */
    profilePicture: {
      type: String,
      default: "",
    },

    /**
     * Block List — users that this user has blocked.
     * Bidirectional exclusion: queries also exclude users who have blocked the requester.
     * Keeping this on User (not Profile) since it's an auth/identity concern.
     */
    blockList: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
      },
    ],

    /**
     * Connections — users that this user is connected with (accepted ConnectionRequests).
     */
    connections: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
      },
    ],

    /**
     * Followers — users that follow this user.
     */
    followers: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
      },
    ],

    /**
     * Following — users that this user follows.
     */
    following: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
      },
    ],
  },
  {
    timestamps: true,
  }
);

// NOTE: { email: 1 } index is created automatically by Mongoose
// via `unique: true` on the email field definition above.
// { blockList: 1 } is needed for reverse-block lookups.
userSchema.index({ blockList: 1 });

// Virtual: full name (not stored in DB)
userSchema.virtual("fullName").get(function () {
  return `${this.firstName} ${this.lastName}`;
});

const User = mongoose.model("User", userSchema);

export default User;
