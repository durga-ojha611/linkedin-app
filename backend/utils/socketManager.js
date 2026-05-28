/**
 * socketManager.js — Socket.io Singleton
 *
 * Problem this solves:
 *   Express controllers need to emit Socket.io events, but `io` is created in
 *   server.js AFTER routes/controllers are imported. Importing server.js from a
 *   controller would create a circular dependency.
 *
 * Solution:
 *   A module-level singleton pattern. server.js calls `initIO(httpServer)` once
 *   at startup. Controllers call `getIO()` at runtime (not at import time), so
 *   the reference is always resolved correctly.
 *
 * userSocketMap:
 *   Maps userId (string) → socketId (string).
 *   Updated on connect/disconnect. Used to check if a user is online and route
 *   events to their specific socket room.
 */

let _io = null;

/**
 * userSocketMap — Online presence registry.
 * Key:   userId string  (MongoDB ObjectId.toString())
 * Value: socketId string (socket.id)
 *
 * Exported so server.js can mutate it in connection/disconnect handlers,
 * and controllers can read it to check online presence.
 */
export const userSocketMap = new Map();

/**
 * initIO — Called ONCE from server.js after `httpServer` is created.
 * Stores the io instance for later retrieval.
 *
 * @param {import('socket.io').Server} io
 */
export const initIO = (io) => {
  _io = io;
};

/**
 * getIO — Returns the initialized Socket.io server instance.
 * Throws if called before `initIO`, which would indicate a startup ordering bug.
 *
 * @returns {import('socket.io').Server}
 */
export const getIO = () => {
  if (!_io) {
    throw new Error(
      "Socket.io has not been initialized. Call initIO(httpServer) in server.js first."
    );
  }
  return _io;
};

/**
 * emitToUser — Utility used by controllers to push a live event to a specific user.
 *
 * If the target user is not online (no entry in userSocketMap), the call is a
 * silent no-op — the notification was already persisted to MongoDB by the
 * calling controller, so no data is lost.
 *
 * @param {string} userId        - Target user's MongoDB ObjectId as string
 * @param {string} event         - Socket.io event name (e.g. 'new_notification')
 * @param {object} payload       - Data to send to the client
 */
export const emitToUser = (userId, event, payload) => {
  if (!_io) return; // Guard: socket not initialized yet (e.g., during tests)
  // Emit to the user's personal room (userId is used as room name in join_room)
  _io.to(userId).emit(event, payload);
};
