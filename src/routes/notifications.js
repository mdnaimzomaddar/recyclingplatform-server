import { Router } from "express";
import { requireAuth } from "../auth.js";
import Notification from "../models/Notification.js";

const router = Router();
router.use(requireAuth);
router.get("/", async (req, res) => res.json(await Notification.find({ userId: req.user.id }).sort("-createdAt").limit(20)));
router.patch("/read", async (req, res) => {
  await Notification.updateMany({ userId: req.user.id }, { read: true });
  res.json({ ok: true });
});
export default router;