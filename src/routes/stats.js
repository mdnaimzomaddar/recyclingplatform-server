import { Router } from "express";
import mongoose from "mongoose";
import { requireAuth, requireRole } from "../auth.js";
import Request from "../models/Request.js";
import Transaction from "../models/Transaction.js";

const router = Router();
const sum = (field) => ({ $sum: { $ifNull: [field, 0] } });
const month = (field) => ({ $dateToString: { format: "%Y-%m", date: field, timezone: "Asia/Dhaka" } });
const byId = { $sort: { _id: 1 } };

router.get("/", requireAuth, requireRole("admin"), async (req, res) => {
  const users = mongoose.connection.db.collection("user");
  const unwind = { $unwind: "$items" };
  const collected = { $match: { collectedAt: { $ne: null } } };
  const [customers, operators, statuses, categories, monthlyRequests, monthlyWaste, revenue, areas, centers] = await Promise.all([
    users.countDocuments({ role: "customer" }),
    users.countDocuments({ role: "operator" }),
    Request.aggregate([{ $group: { _id: "$status", value: { $sum: 1 } } }]),
    Request.aggregate([unwind, { $group: { _id: "$items.categoryName", value: sum("$items.actualWeight"), recycled: sum("$items.recyclableWeight"), rejected: sum("$items.nonRecyclableWeight") } }]),
    Request.aggregate([{ $group: { _id: month("$createdAt"), value: { $sum: 1 } } }, byId]),
    Request.aggregate([collected, unwind, { $group: { _id: month("$collectedAt"), value: sum("$items.actualWeight") } }, byId]),
    Transaction.aggregate([{ $match: { status: "SUCCESS" } }, { $group: { _id: month("$paidAt"), value: sum("$amount") } }, byId]),
    Request.aggregate([collected, unwind, { $group: { _id: "$areaName", value: sum("$items.actualWeight") } }]),
    Request.aggregate([unwind, { $match: { "items.centerName": { $ne: null } } }, { $group: { _id: "$items.centerName", value: sum("$items.recyclableWeight") } }]),
  ]);
  res.json({ customers, operators, statuses, categories, monthlyRequests, monthlyWaste, revenue, areas, centers });
});

export default router;