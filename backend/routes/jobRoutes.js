import express from "express";
import { protect } from "../middleware/authMiddleware.js";
import {
  createJob,
  getJobs,
  getJobById,
  applyForJob,
  closeJob,
} from "../controllers/jobController.js";

const router = express.Router();

// All job routes require authentication
router.use(protect);

/**
 * @route   GET  /api/v1/jobs  — Paginated job feed with search & filters
 * @query   q, jobType, location, page, limit
 * @route   POST /api/v1/jobs  — Create a new job listing
 * @body    { title, company, description, requirements[], location, salaryRange, jobType }
 */
router.route("/").get(getJobs).post(createJob);

/**
 * @route   GET    /api/v1/jobs/:jobId  — Get single job (with hasApplied flag)
 * @route   DELETE /api/v1/jobs/:jobId  — Soft-close listing (poster only)
 */
router.route("/:jobId").get(getJobById).delete(closeJob);

/**
 * @route   POST /api/v1/jobs/:jobId/apply
 * @desc    Apply for a job. Idempotent — duplicate calls return 409.
 * @access  Private
 */
router.post("/:jobId/apply", applyForJob);

export default router;
