import express from "express";
import { protect } from "../middleware/authMiddleware.js";
import { initializeChat, getChats } from "../controllers/chatController.js";

const router = express.Router();

router.use(protect); // All chat routes require authentication

router.post("/initialize", initializeChat);
router.get("/", getChats);

export default router;
