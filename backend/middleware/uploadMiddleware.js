import multer from "multer";
import path from "path";

// Use memory storage to avoid saving files on server disk before uploading to Cloudinary
const storage = multer.memoryStorage();

/**
 * Validates image files (JPEG, JPG, PNG)
 */
const imageFileFilter = (req, file, cb) => {
  const allowedExtensions = /jpeg|jpg|png/;
  const allowedMimeTypes = /image\/jpeg|image\/png|image\/jpg/;

  const extName = allowedExtensions.test(
    path.extname(file.originalname).toLowerCase()
  );
  const mimeType = allowedMimeTypes.test(file.mimetype);

  if (extName && mimeType) {
    return cb(null, true);
  }

  const error = new Error("Invalid file type. Only JPEG, JPG, and PNG images are allowed.");
  error.statusCode = 400;
  cb(error, false);
};

/**
 * Validates media files (Images: JPEG, JPG, PNG | Videos: MP4, MOV, AVI)
 */
const mediaFileFilter = (req, file, cb) => {
  const allowedExtensions = /jpeg|jpg|png|mp4|mov|avi/;
  const allowedMimeTypes = /image\/(jpeg|png|jpg)|video\/(mp4|quicktime|x-msvideo)/;

  const extName = allowedExtensions.test(
    path.extname(file.originalname).toLowerCase()
  );
  const mimeType = allowedMimeTypes.test(file.mimetype);

  if (extName && mimeType) {
    return cb(null, true);
  }

  const error = new Error("Invalid file type. Only JPG/PNG images and MP4/MOV/AVI videos are allowed.");
  error.statusCode = 400;
  cb(error, false);
};

/**
 * Validates resume files (PDF only)
 */
const resumeFileFilter = (req, file, cb) => {
  const allowedExtensions = /pdf/;
  const allowedMimeTypes = /application\/pdf/;

  const extName = allowedExtensions.test(
    path.extname(file.originalname).toLowerCase()
  );
  const mimeType = allowedMimeTypes.test(file.mimetype);

  if (extName && mimeType) {
    return cb(null, true);
  }

  const error = new Error("Invalid file type. Only PDF resumes are allowed.");
  error.statusCode = 400;
  cb(error, false);
};

// Export upload configurations
export const uploadImage = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 }, // 5MB
  fileFilter: imageFileFilter,
});

export const uploadResume = multer({
  storage,
  limits: { fileSize: 10 * 1024 * 1024 }, // 10MB
  fileFilter: resumeFileFilter,
});

export const uploadMedia = multer({
  storage,
  limits: { fileSize: 10 * 1024 * 1024 }, // 10MB (Video limit, images handled in controller)
  fileFilter: mediaFileFilter,
});
