import mongoose from "mongoose";

/**
 * Connects to MongoDB Atlas using the MONGODB_URI from environment variables.
 *
 * Design Decisions:
 * - Single exported async function for clean usage in server.js.
 * - Throws on failure so the server process exits rather than running disconnected.
 * - Mongoose 8.x handles connection pooling and auto-reconnect internally.
 */
const connectDB = async () => {
  try {
    const conn = await mongoose.connect(process.env.MONGODB_URI, {
      // These options are defaults in Mongoose 8, listed here for explicitness
      // serverSelectionTimeoutMS: 5000,  // Fail fast on Atlas connection issues
      // socketTimeoutMS: 45000,          // Close slow sockets after 45s
    });

    console.log(
      `✅ MongoDB Connected: ${conn.connection.host} [DB: ${conn.connection.name}]`
    );
  } catch (error) {
    console.error(`❌ MongoDB Connection Failed: ${error.message}`);
    // Exit with failure code — the process manager (PM2/Docker) will restart
    process.exit(1);
  }
};

export default connectDB;
