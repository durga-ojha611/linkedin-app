import cloudinary from "../config/cloudinary.js";
import { Readable } from "stream";

/**
 * Helper function to upload file buffer to Cloudinary using streams.
 * This avoids writing the file to disk locally, keeping the server stateless.
 *
 * @param {Buffer} fileBuffer - The memory buffer of the file.
 * @param {string} folder - Destination subfolder on Cloudinary.
 * @param {string} resourceType - Cloudinary resource type ('image', 'video', 'raw', or 'auto').
 * @returns {Promise<object>} Cloudinary upload result.
 */
export const uploadToCloudinary = (fileBuffer, folder, resourceType = "auto") => {
  return new Promise((resolve, reject) => {
    const uploadStream = cloudinary.uploader.upload_stream(
      {
        folder: `linkedin-clone/${folder}`,
        resource_type: resourceType,
      },
      (error, result) => {
        if (error) return reject(error);
        resolve(result);
      }
    );

    const stream = new Readable();
    stream.push(fileBuffer);
    stream.push(null); // Signifies end of stream
    stream.pipe(uploadStream);
  });
};
