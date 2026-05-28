import mongoose from "mongoose";

// ─── Sub-Schemas ───────────────────────────────────────────────────────────────

const experienceSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 100 },
    company: { type: String, required: true, trim: true, maxlength: 100 },
    location: { type: String, trim: true },
    from: { type: Date, required: true },
    to: { type: Date, default: null },
    current: { type: Boolean, default: false },
    description: { type: String, trim: true, maxlength: 2000 },
  },
  { _id: true }
);

const educationSchema = new mongoose.Schema(
  {
    school: { type: String, required: true, trim: true, maxlength: 150 },
    degree: { type: String, trim: true, maxlength: 100 },
    fieldOfStudy: { type: String, trim: true, maxlength: 100 },
    from: { type: Date },
    to: { type: Date, default: null },
    current: { type: Boolean, default: false },
  },
  { _id: true }
);

const certificationSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 150 },
    issuingOrganization: { type: String, trim: true, maxlength: 100 },
    issueDate: { type: Date },
    expiryDate: { type: Date, default: null },
    doesNotExpire: { type: Boolean, default: false },
    credentialId: { type: String, trim: true },
    credentialUrl: { type: String, trim: true },
  },
  { _id: true }
);

const projectSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 100 },
    description: { type: String, trim: true, maxlength: 2000 },
    url: { type: String, trim: true },
    from: { type: Date },
    to: { type: Date, default: null },
    current: { type: Boolean, default: false },
  },
  { _id: true }
);

const languageSchema = new mongoose.Schema(
  {
    language: { type: String, required: true, trim: true, maxlength: 50 },
    proficiency: {
      type: String,
      enum: [
        "elementary",
        "limited_working",
        "professional_working",
        "full_professional",
        "native_or_bilingual",
      ],
      default: "professional_working",
    },
  },
  { _id: true }
);

const volunteerSchema = new mongoose.Schema(
  {
    role: { type: String, required: true, trim: true, maxlength: 100 },
    organization: { type: String, required: true, trim: true, maxlength: 100 },
    cause: { type: String, trim: true, maxlength: 100 },
    from: { type: Date },
    to: { type: Date, default: null },
    current: { type: Boolean, default: false },
    description: { type: String, trim: true, maxlength: 2000 },
  },
  { _id: true }
);

const featuredItemSchema = new mongoose.Schema(
  {
    type: {
      type: String,
      enum: ["post", "link", "media"],
      required: true,
    },
    // For type: 'post' — references an existing Post document
    referenceId: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },
    title: { type: String, trim: true, maxlength: 255 },
    description: { type: String, trim: true, maxlength: 1000 },
    mediaUrl: { type: String, trim: true }, // For external links / uploaded media
    thumbnailUrl: { type: String, trim: true },
  },
  { _id: true }
);

const openToWorkSchema = new mongoose.Schema(
  {
    isOpen: { type: Boolean, default: false },
    jobTitles: { type: [String], default: [] },
    location: { type: String, trim: true },
    jobType: {
      type: [String],
      enum: ["full_time", "part_time", "contract", "internship", "remote"],
      default: [],
    },
    startDate: {
      type: String,
      enum: ["immediately", "within_1_month", "within_3_months", "flexible"],
      default: "flexible",
    },
    // Visibility: 'all' = public badge, 'recruiters_only' = hidden from public
    visibility: {
      type: String,
      enum: ["all", "recruiters_only"],
      default: "all",
    },
  },
  { _id: false }
);

// Profile view history entry
const profileViewSchema = new mongoose.Schema(
  {
    viewer: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null, // null = anonymous viewer
    },
    viewedAt: {
      type: Date,
      default: Date.now,
    },
  },
  { _id: false }
);

// ─── Main Profile Schema ───────────────────────────────────────────────────────

/**
 * Profile Schema — ALL professional/display data.
 * Phase 3 additions: vanityUrl, certifications, projects, languages,
 * volunteerExperience, featuredSection, openToWork, profile view tracking.
 */
const profileSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: [true, "User reference is required"],
      unique: true,
    },

    /**
     * Vanity URL slug — custom public profile URL (e.g., /in/john-doe-abc123).
     * Auto-generated from name at registration; can be customized by user.
     */
    vanityUrl: {
      type: String,
      unique: true,
      sparse: true, // Allows multiple null values before user sets one
      trim: true,
      lowercase: true,
      maxlength: [100, "Vanity URL cannot exceed 100 characters"],
      match: [
        /^[a-z0-9-]+$/,
        "Vanity URL can only contain lowercase letters, numbers, and hyphens",
      ],
    },

    headline: {
      type: String,
      trim: true,
      maxlength: [220, "Headline cannot exceed 220 characters"],
      default: "",
    },

    about: {
      type: String,
      trim: true,
      maxlength: [2600, "About section cannot exceed 2600 characters"],
      default: "",
    },

    profilePicture: { type: String, default: "" },
    bannerImage: { type: String, default: "" },

    location: { type: String, trim: true, default: "" },
    website: { type: String, trim: true, default: "" },

    skills: {
      type: [String],
      default: [],
      validate: {
        validator: (arr) => arr.length <= 50,
        message: "Cannot add more than 50 skills",
      },
    },

    experience: { type: [experienceSchema], default: [] },
    education: { type: [educationSchema], default: [] },
    certifications: { type: [certificationSchema], default: [] },
    projects: { type: [projectSchema], default: [] },
    languages: { type: [languageSchema], default: [] },
    volunteerExperience: { type: [volunteerSchema], default: [] },
    featuredSection: { type: [featuredItemSchema], default: [] },
    openToWork: { type: openToWorkSchema, default: () => ({}) },

    // ── Profile View Tracking ──────────────────────────────────────────────────
    /**
     * Total profile view count (monotonically increasing).
     * Displayed publicly as "X profile views".
     */
    profileViews: {
      type: Number,
      default: 0,
    },

    /**
     * Rolling 90-day view history.
     * Stores viewer IDs (or null for anonymous) for "Who viewed your profile".
     * Capped at 500 entries; old entries pruned on each new view.
     */
    viewHistory: {
      type: [profileViewSchema],
      default: [],
    },
  },
  {
    timestamps: true,
  }
);

// NOTE: { user: 1 } and { vanityUrl: 1 } indexes are created automatically
// by Mongoose via `unique: true` on the field definition above.
// Defining them again with schema.index() would cause a duplicate index warning.

// Text index for search (not covered by field-level options)
profileSchema.index({ headline: "text" });

const Profile = mongoose.model("Profile", profileSchema);

export default Profile;
