import mongoose from "mongoose";

/**
 * Job Schema — Powers the LinkedIn-style Jobs Engine.
 *
 * Design Decisions:
 *   - `applicants` is an array of ObjectIds on the Job document itself.
 *     For a production system at scale you'd break this into a separate
 *     JobApplication collection, but for this project it avoids an extra
 *     collection and a join for listing a job's applicant count.
 *   - `requirements` is stored as a string array rather than embedded objects
 *     to keep queries and indexing simple.
 *   - Full-text search on title/description is handled via regex in the controller
 *     (suitable for this scale). A `$text` index is added for future Atlas Search migration.
 *   - `salaryRange` is an optional sub-document so partial data is fine (just min, just max, neither).
 */
const jobSchema = new mongoose.Schema(
  {
    title: {
      type: String,
      required: [true, "Job title is required"],
      trim: true,
      maxlength: [150, "Job title cannot exceed 150 characters"],
    },

    company: {
      type: String,
      required: [true, "Company name is required"],
      trim: true,
      maxlength: [100, "Company name cannot exceed 100 characters"],
    },

    description: {
      type: String,
      required: [true, "Job description is required"],
      trim: true,
      maxlength: [10000, "Description cannot exceed 10,000 characters"],
    },

    /**
     * requirements — Array of strings.
     * e.g. ["3+ years React", "Node.js", "Strong communication skills"]
     * Indexed for skill-based search queries.
     */
    requirements: {
      type: [String],
      default: [],
      validate: {
        validator: (arr) => arr.length <= 30,
        message: "A job listing can have at most 30 requirements.",
      },
    },

    location: {
      type: String,
      required: [true, "Job location is required"],
      trim: true,
      maxlength: [100, "Location cannot exceed 100 characters"],
    },

    salaryRange: {
      min: {
        type: Number,
        min: [0, "Minimum salary cannot be negative"],
      },
      max: {
        type: Number,
        min: [0, "Maximum salary cannot be negative"],
      },
      currency: {
        type: String,
        default: "USD",
        uppercase: true,
        trim: true,
        maxlength: [5, "Currency code cannot exceed 5 characters"],
      },
    },

    jobType: {
      type: String,
      enum: {
        values: [
          "Full-time",
          "Part-time",
          "Contract",
          "Internship",
          "Remote",
          "Hybrid",
          "Freelance",
        ],
        message:
          "jobType must be one of: Full-time, Part-time, Contract, Internship, Remote, Hybrid, Freelance",
      },
      required: [true, "Job type is required"],
    },

    /**
     * applicants — Array of User ObjectIds who have applied.
     * Used for: apply action (addToSet), applicant count, and self-service
     * "have I applied?" checks without an extra collection.
     */
    applicants: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
      },
    ],

    /**
     * postedBy — The User who created this listing.
     * Used for ownership checks (edit/delete) and poster profile display.
     */
    postedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: [true, "Job poster is required"],
    },

    /**
     * isActive — Soft delete / close job listing without removing the document.
     * Closed listings still appear in a poster's dashboard but not in public search.
     */
    isActive: {
      type: Boolean,
      default: true,
    },
  },
  {
    timestamps: true,
  }
);

// ─── Indexes ──────────────────────────────────────────────────────────────────

// Text index for full-text search across title, company, description, requirements
jobSchema.index({ title: "text", description: "text", requirements: "text" });

// Compound index: active jobs sorted by newest — powers the default job feed
jobSchema.index({ isActive: 1, createdAt: -1 });

// Index for employer dashboard: "all jobs posted by user X"
jobSchema.index({ postedBy: 1, createdAt: -1 });

// Index for jobType filter queries
jobSchema.index({ jobType: 1, isActive: 1 });

const Job = mongoose.model("Job", jobSchema);

export default Job;
