import { createServer } from "http";
import express from "express";
import cors from "cors";
import helmet from "helmet";
import morgan from "morgan";
import rateLimit from "express-rate-limit";
import dotenv from "dotenv";
import { Server as SocketIOServer } from "socket.io";
import jwt from "jsonwebtoken";

import connectDB from "./config/db.js";
import { initIO, userSocketMap, emitToUser } from "./utils/socketManager.js";
import Message from "./models/Message.js";

import authRoutes from "./routes/authRoutes.js";
import profileRoutes from "./routes/profileRoutes.js";
import postRoutes from "./routes/postRoutes.js";
import connectionRoutes from "./routes/connectionRoutes.js";
import notificationRoutes from "./routes/notificationRoutes.js";
import searchRoutes from "./routes/searchRoutes.js";
import uploadRoutes from "./routes/uploadRoutes.js";
import jobRoutes from "./routes/jobRoutes.js";
import messageRoutes from "./routes/messageRoutes.js";
import userRoutes from "./routes/userRoutes.js";
import chatRoutes from "./routes/chatRoutes.js";

// ─── Environment Variables ─────────────────────────────────────────────────────
dotenv.config();

// ─── Connect to Database ───────────────────────────────────────────────────────
connectDB();

// ─── App Initialization ────────────────────────────────────────────────────────
const app = express();

/**
 * Wrap Express in a native HTTP server so Socket.io can share the same port.
 * Socket.io needs access to the raw http.Server instance, not the Express app.
 */
const httpServer = createServer(app);

// ─── Security Middleware ───────────────────────────────────────────────────────

/**
 * Helmet: Sets secure HTTP headers.
 * Protects against XSS, clickjacking, MIME sniffing, etc.
 */
app.use(helmet());

/**
 * CORS: Restricts which origins can access the API.
 * The same origin list is reused for Socket.io below.
 */
const allowedOriginFn = (origin, callback) => {
  // Allow requests with no origin (mobile apps, curl, server-to-server)
  if (!origin) return callback(null, true);
  if (
    origin.startsWith("http://localhost") ||
    origin.startsWith("http://127.0.0.1")
  ) {
    return callback(null, true);
  }
  if (process.env.CLIENT_URL && origin === process.env.CLIENT_URL) {
    return callback(null, true);
  }
  callback(new Error("Not allowed by CORS"));
};

const corsOptions = {
  origin: allowedOriginFn,
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization"],
  credentials: true,
};
app.use(cors(corsOptions));

/**
 * Global Rate Limiter: Applies to ALL HTTP routes.
 * Socket.io events are not affected — handled separately if needed.
 */
const globalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 200,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: "Too many requests from this IP, please try again after 15 minutes.",
  },
});
app.use(globalLimiter);

// ─── Body Parsing ──────────────────────────────────────────────────────────────
app.use(express.json({ limit: "10kb" }));
app.use(express.urlencoded({ extended: true, limit: "10kb" }));

// ─── HTTP Request Logging ──────────────────────────────────────────────────────
if (process.env.NODE_ENV === "development") {
  app.use(morgan("dev"));
}

// ─── Health Check ──────────────────────────────────────────────────────────────
app.get("/health", (req, res) => {
  res.status(200).json({
    success: true,
    message: "Server is healthy",
    environment: process.env.NODE_ENV,
    timestamp: new Date().toISOString(),
    onlineUsers: userSocketMap.size,
  });
});

// ─── API Routes ────────────────────────────────────────────────────────────────
app.use("/api/v1/auth", authRoutes);
app.use("/api/v1/profile", profileRoutes);
app.use("/api/v1/posts", postRoutes);
app.use("/api/v1/connections", connectionRoutes);
app.use("/api/v1/notifications", notificationRoutes);
app.use("/api/v1/search", searchRoutes);
app.use("/api/v1/users", userRoutes);
app.use("/api/v1/upload", uploadRoutes);
app.use("/api/v1/jobs", jobRoutes);
app.use("/api/v1/messages", messageRoutes);
app.use("/api/v1/chats", chatRoutes);

// ─── 404 Handler — Unmatched Routes ───────────────────────────────────────────
app.use((req, res, next) => {
  const error = new Error(`Route not found: ${req.method} ${req.originalUrl}`);
  error.statusCode = 404;
  next(error);
});

// ─── Global Error Handler ─────────────────────────────────────────────────────
/**
 * Centralized error handling middleware.
 * ALL errors thrown/passed via next(error) anywhere in the app land here.
 */
// eslint-disable-next-line no-unused-vars
app.use((error, req, res, next) => {
  let statusCode = error.statusCode || 500;
  let message = error.message || "Internal Server Error";

  if (error.name === "CastError") {
    statusCode = 400;
    message = `Invalid ${error.path}: ${error.value}`;
  }

  if (error.name === "ValidationError") {
    statusCode = 400;
    message = Object.values(error.errors)
      .map((err) => err.message)
      .join(", ");
  }

  if (error.code === 11000) {
    statusCode = 409;
    const field = Object.keys(error.keyValue)[0];
    message = `${field.charAt(0).toUpperCase() + field.slice(1)} already exists.`;
  }

  if (error.name === "JsonWebTokenError") {
    statusCode = 401;
    message = "Invalid token. Please log in again.";
  }

  if (error.name === "TokenExpiredError") {
    statusCode = 401;
    message = "Your session has expired. Please log in again.";
  }

  const response = {
    success: false,
    message,
    ...(process.env.NODE_ENV === "development" && { stack: error.stack }),
  };

  res.status(statusCode).json(response);
});

// ─── Socket.io Initialization ─────────────────────────────────────────────────
/**
 * Attach Socket.io to the HTTP server (NOT app.listen's return value).
 * CORS config mirrors the Express config so browser clients can connect.
 */
const io = new SocketIOServer(httpServer, {
  cors: {
    origin: allowedOriginFn,
    methods: ["GET", "POST"],
    credentials: true,
  },
});

// Store io in the singleton so controllers can call emitToUser() anywhere
initIO(io);

// ─── Socket.io JWT Authentication Middleware ───────────────────────────────────
/**
 * All socket connections must supply a valid JWT in the handshake.
 * The token is read from `socket.handshake.auth.token` (set by the client).
 *
 * On success: socket.userId is set for use in event handlers below.
 * On failure: the connection is rejected before any events can fire.
 *
 * Client usage:
 *   const socket = io(SERVER_URL, {
 *     auth: { token: localStorage.getItem('ln_token') }
 *   });
 */
io.use((socket, next) => {
  try {
    const token = socket.handshake.auth?.token;

    if (!token) {
      return next(new Error("Authentication error: No token provided."));
    }

    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    // Attach the decoded userId to the socket object for use in event handlers
    socket.userId = decoded.id;
    next();
  } catch {
    next(new Error("Authentication error: Invalid or expired token."));
  }
});

// ─── Socket.io Connection Handler ─────────────────────────────────────────────
io.on("connection", (socket) => {
  const userId = socket.userId;

  // ── join_room ────────────────────────────────────────────────────────────────
  /**
   * Every authenticated user joins a personal room named after their userId.
   * This is the addressing mechanism used by emitToUser() in controllers.
   *
   * Called automatically on connect — the client does NOT need to emit this
   * manually, but calling it again is safe (joining the same room is a no-op).
   *
   * Room name === userId string (MongoDB ObjectId)
   * This means emitting to `io.to(userId)` routes to exactly one user across
   * any number of open tabs/devices.
   */
  socket.join(userId);
  userSocketMap.set(userId, socket.id);

  console.log(`🔌 Socket connected: user=${userId} socket=${socket.id} | online=${userSocketMap.size}`);

  // ── send_message ─────────────────────────────────────────────────────────────
  /**
   * Real-time message delivery.
   *
   * Flow:
   *   1. Client emits `send_message` with { receiverId, text }.
   *   2. Server saves the message to MongoDB (guaranteed delivery even if
   *      receiver is offline — they fetch it via REST GET /messages/:peerId).
   *   3. Server emits `receive_message` to the receiver's personal room.
   *      If the receiver is online, they see it instantly.
   *      If offline, the emit silently no-ops; the DB record is the source of truth.
   *   4. Server emits `message_sent` back to the SENDER's socket as confirmation
   *      (includes the saved message with _id and timestamps for the UI).
   *
   * Error handling:
   *   Errors are emitted back to the sender's socket as `message_error` events
   *   rather than crashing the server or leaving the client hanging.
   */
  socket.on("send_message", async (data) => {
    try {
      const { receiverId, text } = data ?? {};

      // ── Input validation ───────────────────────────────────────────────────
      if (!receiverId || typeof receiverId !== "string") {
        return socket.emit("message_error", { message: "receiverId is required." });
      }
      if (!text || typeof text !== "string" || !text.trim()) {
        return socket.emit("message_error", { message: "Message text is required." });
      }
      if (text.trim().length > 5000) {
        return socket.emit("message_error", {
          message: "Message cannot exceed 5000 characters.",
        });
      }
      if (receiverId === userId) {
        return socket.emit("message_error", {
          message: "You cannot send a message to yourself.",
        });
      }

      // ── Persist to MongoDB ─────────────────────────────────────────────────
      const message = await Message.create({
        sender: userId,
        receiver: receiverId,
        text: text.trim(),
      });

      // Update or create Chat document for these two users
      const Chat = (await import("./models/Chat.js")).default;
      await Chat.findOneAndUpdate(
        { participants: { $all: [userId, receiverId] } },
        {
          $set: { lastMessage: message._id },
          $setOnInsert: { participants: [userId, receiverId] },
        },
        { upsert: true, new: true }
      );

      const payload = {
        _id: message._id,
        sender: message.sender,
        receiver: message.receiver,
        text: message.text,
        isRead: message.isRead,
        createdAt: message.createdAt,
      };

      // ── Deliver to receiver (live) ─────────────────────────────────────────
      // emitToUser uses io.to(receiverId) — targets ALL of receiver's open tabs
      emitToUser(receiverId, "receive_message", payload);

      // ── Confirm back to sender ─────────────────────────────────────────────
      socket.emit("message_sent", payload);
    } catch (error) {
      console.error("❌ send_message error:", error);
      socket.emit("message_error", { message: "Failed to send message. Please try again." });
    }
  });

  // ── disconnect ───────────────────────────────────────────────────────────────
  /**
   * Clean up online presence map when a user disconnects.
   * Guards against removing a userId that has since reconnected on a different
   * socket (e.g., page refresh) by checking the stored socketId still matches.
   */
  socket.on("disconnect", () => {
    if (userSocketMap.get(userId) === socket.id) {
      userSocketMap.delete(userId);
    }
    console.log(`🔌 Socket disconnected: user=${userId} | online=${userSocketMap.size}`);
  });
});


// ─── Start Server ─────────────────────────────────────────────────────────────
const PORT = process.env.PORT || 5000;

/**
 * IMPORTANT: Listen on `httpServer`, NOT `app`.
 * app.listen() creates its own http.Server internally, which Socket.io would
 * not be attached to. httpServer.listen() uses the same server Socket.io upgraded.
 */
const server = httpServer.listen(PORT, () => {
  console.log(
    `🚀 Server running in ${process.env.NODE_ENV} mode on port ${PORT}`
  );
  console.log(`⚡ Socket.io ready — waiting for connections`);
});

// ─── Graceful Shutdown ────────────────────────────────────────────────────────
/**
 * Closes the HTTP server cleanly so the OS releases the TCP port immediately.
 * Without this, nodemon SIGTERM leaves the port held until the kernel times it
 * out (~30 s), causing EADDRINUSE on the very next restart.
 */

function gracefulShutdown(signal) {
  console.log(`\n⚠️  ${signal} received — shutting down gracefully…`);
  server.close(() => {
    console.log("✅ HTTP server closed. Port released.");
    process.exit(0);
  });

  // Force-exit after 5 s if existing connections stall shutdown
  setTimeout(() => {
    console.error("⏱  Forced exit after timeout.");
    process.exit(1);
  }, 5000).unref();
}

// nodemon sends SIGUSR2 to restart; also handle SIGTERM (Docker / PM2) and SIGINT (Ctrl+C)
process.once("SIGTERM", () => gracefulShutdown("SIGTERM"));
process.once("SIGINT", () => gracefulShutdown("SIGINT"));
process.once("SIGUSR2", () => gracefulShutdown("SIGUSR2")); // nodemon restart signal

process.on("unhandledRejection", (reason) => {
  console.error("❌ Unhandled Rejection:", reason);
  gracefulShutdown("unhandledRejection");
});

process.on("uncaughtException", (error) => {
  console.error("❌ Uncaught Exception:", error);
  // Don't call gracefulShutdown if server never started (e.g. EADDRINUSE)
  if (error.code === "EADDRINUSE") {
    console.error(`🔴 Port ${PORT} is already in use. Kill the old process first:`);
    console.error(`   lsof -ti:${PORT} | xargs kill -9`);
    process.exit(1);
  }
  gracefulShutdown("uncaughtException");
});

export default app;

