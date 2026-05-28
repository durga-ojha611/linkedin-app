import mongoose from "mongoose";
import Job from "../models/Job.js";
import { isValidObjectId, createError, paginationOptions } from "../utils/helpers.js";

// ─── CREATE JOB LISTING ───────────────────────────────────────────────────────
/**
 * POST /api/v1/jobs
 *
 * Creates a new job listing. The authenticated user becomes `postedBy`.
 * Validates required fields and enforces salary range logic (max >= min).
 *
 * @access Private
 */
export const createJob = async (req, res, next) => {
  try {
    const {
      title,
      company,
      description,
      requirements,
      location,
      salaryRange,
      jobType,
    } = req.body;

    // Validate salary range consistency if both bounds are provided
    if (
      salaryRange?.min !== undefined &&
      salaryRange?.max !== undefined &&
      salaryRange.max < salaryRange.min
    ) {
      return next(
        createError("salaryRange.max must be greater than or equal to salaryRange.min.", 400)
      );
    }

    const job = await Job.create({
      title,
      company,
      description,
      requirements: Array.isArray(requirements) ? requirements : [],
      location,
      salaryRange: salaryRange || {},
      jobType,
      postedBy: req.user._id,
    });

    res.status(201).json({
      success: true,
      message: "Job listing created successfully.",
      data: { job },
    });
  } catch (error) {
    next(error);
  }
};

// ─── GET JOBS (SEARCH + FILTER) ───────────────────────────────────────────────
/**
 * GET /api/v1/jobs
 *
 * Returns paginated, active job listings with optional search and filtering.
 *
 * Query parameters:
 *   q        — Full-text regex search across title AND requirements (skills).
 *              E.g. ?q=React searches both "Senior React Developer" titles and
 *              "React" in requirements arrays.
 *   jobType  — Filter by job type. E.g. ?jobType=Remote
 *   location — Partial match on location. E.g. ?location=New York
 *   page     — Pagination page (default: 1)
 *   limit    — Results per page (default: 10, max: 50)
 *
 * Why regex over $text index here?
 *   $text requires an exact phrase match on the indexed fields. Regex (with `i` flag)
 *   gives us contains-style search and is flexible enough for this project scale.
 *   The $text index is kept on the schema for future Atlas Search upgrade.
 *
 * @access Private
 */
export const getJobs = async (req, res, next) => {
  try {
    const { q, jobType, location } = req.query;
    const { page, limit, skip } = paginationOptions(req.query);

    // Base filter: only active listings
    const filter = { isActive: true };

    // Full-text search: match query against title OR requirements
    if (q && q.trim()) {
      const regex = new RegExp(q.trim(), "i"); // case-insensitive partial match
      filter.$or = [
        { title: regex },
        { company: regex },
        { requirements: regex }, // Mongoose matches if ANY element in the array matches
      ];
    }

    // Exact-match enum filter for job type
    if (jobType) {
      filter.jobType = jobType;
    }

    // Partial location match
    if (location && location.trim()) {
      filter.location = new RegExp(location.trim(), "i");
    }

    const [jobs, total] = await Promise.all([
      Job.find(filter)
        .populate({
          path: "postedBy",
          select: "firstName lastName",
          populate: { path: "profile", select: "headline profilePicture vanityUrl" },
        })
        // Use lean() for pure read performance — we don't need Mongoose document methods
        .select("-applicants") // Don't leak full applicant list in the feed; use /jobs/:id for that
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      Job.countDocuments(filter),
    ]);

    res.status(200).json({
      success: true,
      message: "Jobs fetched successfully.",
      data: {
        jobs,
        pagination: { total, page, limit, pages: Math.ceil(total / limit) },
      },
    });
  } catch (error) {
    next(error);
  }
};

// ─── GET SINGLE JOB ────────────────────────────────────────────────────────────
/**
 * GET /api/v1/jobs/:jobId
 *
 * Returns a single job listing with full details, including applicant count
 * and whether the current user has already applied.
 *
 * @access Private
 */
export const getJobById = async (req, res, next) => {
  try {
    const { jobId } = req.params;

    if (!isValidObjectId(jobId)) {
      return next(createError("Invalid job ID.", 400));
    }

    const job = await Job.findById(jobId)
      .populate({
        path: "postedBy",
        select: "firstName lastName",
        populate: { path: "profile", select: "headline profilePicture vanityUrl" },
      })
      .lean();

    if (!job || !job.isActive) {
      return next(createError("Job listing not found.", 404));
    }

    // Expose applicant count and self-application status; do NOT leak all applicant IDs
    const applicantCount = job.applicants.length;
    const hasApplied = job.applicants.some(
      (id) => id.toString() === req.user._id.toString()
    );

    // Strip raw applicant array from the response
    const { applicants: _applicants, ...jobData } = job;

    res.status(200).json({
      success: true,
      message: "Job listing fetched successfully.",
      data: { job: { ...jobData, applicantCount, hasApplied } },
    });
  } catch (error) {
    next(error);
  }
};

// ─── APPLY FOR A JOB ──────────────────────────────────────────────────────────
/**
 * POST /api/v1/jobs/:jobId/apply
 *
 * Adds the current user's ID to the job's `applicants` array.
 * Uses $addToSet to guarantee idempotency — a user can only apply once.
 *
 * Guards:
 *   - Job must exist and be active.
 *   - Poster cannot apply to their own listing.
 *   - Duplicate application is rejected with 409.
 *
 * @access Private
 */
export const applyForJob = async (req, res, next) => {
  try {
    const { jobId } = req.params;
    const userId = req.user._id.toString();

    if (!isValidObjectId(jobId)) {
      return next(createError("Invalid job ID.", 400));
    }

    const job = await Job.findById(jobId).select("postedBy isActive applicants");

    if (!job || !job.isActive) {
      return next(createError("Job listing not found.", 404));
    }

    // Prevent the poster from applying to their own job
    if (job.postedBy.toString() === userId) {
      return next(createError("You cannot apply to your own job listing.", 400));
    }

    // Check for duplicate application before touching the DB
    const alreadyApplied = job.applicants.some(
      (id) => id.toString() === userId
    );

    if (alreadyApplied) {
      return next(createError("You have already applied to this job.", 409));
    }

    // Atomic add — $addToSet is a second line of defense against race conditions
    await Job.findByIdAndUpdate(
      jobId,
      { $addToSet: { applicants: req.user._id } },
      { new: false } // We don't need the updated doc returned
    );

    res.status(200).json({
      success: true,
      message: "Application submitted successfully.",
      data: { jobId, applied: true },
    });
  } catch (error) {
    next(error);
  }
};

// ─── CLOSE / DELETE JOB LISTING ───────────────────────────────────────────────
/**
 * DELETE /api/v1/jobs/:jobId
 *
 * Soft-closes a job listing (isActive → false). The document is preserved so
 * applicants and the poster can still see it. Only the poster can close it.
 *
 * @access Private
 */
export const closeJob = async (req, res, next) => {
  try {
    const { jobId } = req.params;

    if (!isValidObjectId(jobId)) {
      return next(createError("Invalid job ID.", 400));
    }

    const job = await Job.findById(jobId).select("postedBy isActive");

    if (!job) {
      return next(createError("Job listing not found.", 404));
    }

    if (job.postedBy.toString() !== req.user._id.toString()) {
      return next(createError("Forbidden. Only the job poster can close this listing.", 403));
    }

    if (!job.isActive) {
      return res.status(200).json({
        success: true,
        message: "Job listing was already closed.",
        data: null,
      });
    }

    job.isActive = false;
    await job.save();

    res.status(200).json({
      success: true,
      message: "Job listing closed successfully.",
      data: null,
    });
  } catch (error) {
    next(error);
  }
};
