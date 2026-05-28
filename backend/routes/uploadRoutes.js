import express from "express";
import multer from "multer";
import { protect } from "../middleware/authMiddleware.js";
import { uploadImage, uploadResume } from "../middleware/uploadMiddleware.js";
import { uploadToCloudinary } from "../utils/cloudinaryUploader.js";

const router = express.Router();

/**
 * @route   POST /api/v1/upload/image
 * @desc    Upload an image file (JPEG, JPG, PNG) — Max 5MB
 * @access  Private
 */
router.post(
  "/image",
  protect,
  uploadImage.single("file"),
  async (req, res, next) => {
    try {
      if (!req.file) {
        return res.status(400).json({
          success: false,
          message: "No file uploaded. Please upload a file using the field name 'file'.",
        });
      }

      const result = await uploadToCloudinary(req.file.buffer, "images", "image");

      res.status(200).json({
        success: true,
        message: "Image uploaded successfully.",
        data: {
          url: result.secure_url,
          publicId: result.public_id,
          format: result.format,
          bytes: result.bytes,
        },
      });
    } catch (error) {
      next(error);
    }
  }
);

/**
 * @route   POST /api/v1/upload/resume
 * @desc    Upload a resume file (PDF) — Max 10MB
 * @access  Private
 */
router.post(
  "/resume",
  protect,
  uploadResume.single("file"),
  async (req, res, next) => {
    try {
      if (!req.file) {
        return res.status(400).json({
          success: false,
          message: "No file uploaded. Please upload a file using the field name 'file'.",
        });
      }

      // PDF is uploaded as 'raw' to preserve document integrity
      const result = await uploadToCloudinary(req.file.buffer, "resumes", "raw");

      res.status(200).json({
        success: true,
        message: "Resume uploaded successfully.",
        data: {
          url: result.secure_url,
          publicId: result.public_id,
          bytes: result.bytes,
        },
      });
    } catch (error) {
      next(error);
    }
  }
);

/**
 * Specialized inline error-handling middleware for Multer & File Validation errors.
 * Captures file size limits and mimetype rejections gracefully.
 */
const handleUploadError = (err, req, res, next) => {
  if (err instanceof multer.MulterError) {
    if (err.code === "LIMIT_FILE_SIZE") {
      const limit = req.path.includes("resume") ? "10MB" : "5MB";
      return res.status(400).json({
        success: false,
        message: `File size limit exceeded. Maximum allowed size is ${limit}.`,
      });
    }
    return res.status(400).json({
      success: false,
      message: `Upload error: ${err.message}`,
    });
  }

  if (err) {
    return res.status(err.statusCode || 400).json({
      success: false,
      message: err.message || "An error occurred during file upload.",
    });
  }

  next();
};

// Attach the error-handling middleware to catch errors from multer/fileFilter
router.use(handleUploadError);

export default router;
