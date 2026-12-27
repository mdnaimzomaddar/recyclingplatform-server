import { Router } from "express";
import { requireAuth, requireRole } from "../auth.js";
import Request from "../models/Request.js";
import { notify } from "../models/Notification.js";
import Center from "../models/Center.js";

const router = Router();
router.use(requireAuth, requireRole("operator"));
const bad = (res, message) => res.status(400).json({ message });

router.get("/requests", async (req, res) => {
  res.json(await Request.find({ operatorId: req.user.id }).sort("-createdAt"));
});

router.get("/stats", async (req, res) => {
  const mine = { $match: { operatorId: req.user.id } };
  const [statuses, categories, monthly] = await Promise.all([
    Request.aggregate([mine, { $group: { _id: "$status", value: { $sum: 1 } } }]),
    Request.aggregate([mine, { $unwind: "$items" }, { $match: { "items.actualWeight": { $gt: 0 } } },
      { $group: { _id: "$items.categoryName", value: { $sum: "$items.actualWeight" } } }]),
    Request.aggregate([mine, { $match: { collectedAt: { $ne: null } } },
      { $group: { _id: { $dateToString: { format: "%Y-%m", date: "$collectedAt" } }, value: { $sum: 1 } } }, { $sort: { _id: 1 } }]),
  ]);
  res.json({ statuses, categories, monthly });
});

router.patch("/requests/:id/schedule", async (req, res) => {
  const { confirmedDate, confirmedSlot } = req.body;
  if (!confirmedDate || !confirmedSlot || confirmedDate < new Date().toISOString().slice(0, 10)) return bad(res, "Choose a valid date and time");
  const doc = await Request.findOneAndUpdate(
    { _id: req.params.id, operatorId: req.user.id, status: { $in: ["APPROVED", "SCHEDULED"] } },
    { confirmedDate, confirmedSlot, status: "SCHEDULED" }, { new: true }
  );
  if (!doc) return bad(res, "This request cannot be scheduled");
  await notify(doc.customerId, `Pickup for ${doc.requestNumber} scheduled on ${confirmedDate}, ${confirmedSlot}`);
  res.json(doc);
});

router.patch("/requests/:id/collect", async (req, res) => {
  const { weights = {}, collectionNotes, proofImage } = req.body;
  const doc = await Request.findOne({ _id: req.params.id, operatorId: req.user.id, status: "SCHEDULED" });
  if (!doc) return bad(res, "Schedule the pickup first");
  for (const item of doc.items) {
    const weight = Number(weights[String(item.category)]);
    if (!(weight > 0) || weight > 100000) return bad(res, `Enter a valid weight for ${item.categoryName}`);
    item.actualWeight = weight;
  }
  // backend calculation with the saved prices
  doc.finalFee = Math.round(doc.items.reduce((sum, i) => sum + i.actualWeight * i.unitPrice, 0) * 100) / 100;
  doc.set({ collectionNotes, proofImage, collectedAt: new Date(), status: "COLLECTED" });
  await doc.save();
  await notify(doc.customerId, `Waste collected for ${doc.requestNumber}`);
  res.json(doc);
});

router.patch("/requests/:id/confirm-fee", async (req, res) => {
  const doc = await Request.findOneAndUpdate(
    { _id: req.params.id, operatorId: req.user.id, status: "COLLECTED" },
    { status: "AWAITING_PAYMENT" }, { new: true }
  );
  if (!doc) return bad(res, "Nothing to confirm");
  await notify(doc.customerId, `Please pay ৳${doc.finalFee} for ${doc.requestNumber}`);
  res.json(doc);
});

router.patch("/requests/:id/recycle", async (req, res) => {
  const { category, recyclableWeight, nonRecyclableWeight, center, processingNotes } = req.body;
  const doc = await Request.findOne({ _id: req.params.id, operatorId: req.user.id, status: "PAID" });
  if (!doc) return bad(res, "Recycling can be recorded only after payment");
  const item = doc.items.find((i) => String(i.category) === category);
  if (!item) return bad(res, "Category not found");
  const yes = Number(recyclableWeight), no = Number(nonRecyclableWeight);
  if (!(yes >= 0 && no >= 0) || Math.abs(yes + no - item.actualWeight) > 0.001)
    return bad(res, `Recyclable + non-recyclable must equal ${item.actualWeight} kg`);
  const chosen = center ? await Center.findOne({ _id: center, isActive: true }) : null;
  if (center && !chosen) return bad(res, "This recycling center is not active");
  item.set({ recyclableWeight: yes, nonRecyclableWeight: no, center: chosen?._id, centerName: chosen?.name, processingNotes, processingStatus: "PROCESSED" });
  await doc.save();
  res.json(doc);
});

router.patch("/requests/:id/complete", async (req, res) => {
  const doc = await Request.findOneAndUpdate(
    { _id: req.params.id, operatorId: req.user.id, status: "PAID", "items.processingStatus": { $ne: "PENDING" }, "items.recyclableWeight": { $exists: true } },
    { status: "COMPLETED" }, { new: true }
  );
  if (!doc) return bad(res, "Process every category first");
  await notify(doc.customerId, `Recycling completed for ${doc.requestNumber}`);
  res.json(doc);
});

export default router;