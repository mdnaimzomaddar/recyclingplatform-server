import { Router } from "express";
import mongoose from "mongoose";
import { requireAuth, requireRole } from "../auth.js";
import Request from "../models/Request.js";
import Category from "../models/Category.js";
import Area from "../models/Area.js";
import { notify } from "../models/Notification.js";

const users = () => mongoose.connection.db.collection("user");
const findUser = (id) => users().findOne({ _id: new mongoose.Types.ObjectId(id) });
const bad = (res, message) => res.status(400).json({ message });
const OPEN = ["REQUESTED", "APPROVED", "SCHEDULED"];

export const requests = Router();
requests.use(requireAuth);

requests.post("/", requireRole("customer"), async (req, res) => {
  const { items, area, address, preferredDate, timeSlot, instructions } = req.body;
  if (!items?.length || !area || !address?.trim() || !preferredDate || !timeSlot) return bad(res, "Fill all required fields");
  if (preferredDate < new Date().toISOString().slice(0, 10)) return bad(res, "Choose today or a later date");
  const serviceArea = await Area.findOne({ _id: area, isActive: true });
  if (!serviceArea) return bad(res, "This area is not available");

  const categories = await Category.find({ _id: { $in: items.map((i) => i.category) }, isActive: true });
  if (categories.length !== items.length) return bad(res, "A selected category is not available");
  const saved = items.map((i) => {
    const c = categories.find((x) => x.id === i.category);
    return { category: c.id, categoryName: c.name, unitPrice: c.pricePerKg, estimatedWeight: Number(i.estimatedWeight), description: i.description, image: i.image };
  });
  if (saved.some((i) => !(i.estimatedWeight > 0))) return bad(res, "Weight must be more than 0");

  const user = await findUser(req.user.id);
  const doc = await Request.create({
    requestNumber: `WR-${Date.now().toString(36).toUpperCase()}${Math.floor(Math.random() * 90 + 10)}`,
    customerId: req.user.id, customerName: user.name, customerEmail: user.email, customerPhone: user.phone,
    items: saved, area, areaName: serviceArea.name, address, preferredDate, timeSlot, instructions,
    estimatedFee: saved.reduce((sum, i) => sum + i.estimatedWeight * i.unitPrice, 0),
  });
  const admins = await users().find({ role: "admin" }).toArray();
  await Promise.all(admins.map((a) => notify(String(a._id), `New request ${doc.requestNumber}`)));
  res.status(201).json(doc);
});

requests.get("/", requireRole("customer"), async (req, res) => {
  res.json(await Request.find({ customerId: req.user.id }).sort("-createdAt"));
});

requests.get("/:id", async (req, res) => {
  const own = { customer: { customerId: req.user.id }, operator: { operatorId: req.user.id }, admin: {} }[req.user.role];
  const doc = await Request.findOne({ _id: req.params.id, ...own });
  doc ? res.json(doc) : res.status(404).json({ message: "Request not found" });
});

requests.patch("/:id/cancel", requireRole("customer", "admin"), async (req, res) => {
  const own = req.user.role === "customer" ? { customerId: req.user.id } : {};
  const doc = await Request.findOneAndUpdate({ _id: req.params.id, status: { $in: OPEN }, ...own }, { status: "CANCELLED" }, { new: true });
  if (!doc) return bad(res, "This request can no longer be cancelled");
  if (req.user.role === "admin") await notify(doc.customerId, `Request ${doc.requestNumber} was cancelled`);
  if (doc.operatorId) await notify(doc.operatorId, `Request ${doc.requestNumber} was cancelled`);
  res.json(doc);
});

export const adminRequests = Router();
adminRequests.use(requireAuth, requireRole("admin"));

adminRequests.get("/", async (req, res) => {
  const { search, status, payment } = req.query;
  const page = Math.max(1, Number(req.query.page) || 1);
  const filter = {};
  if (status) filter.status = String(status);
  if (payment) filter.paymentStatus = String(payment);
  if (search) {
    const text = new RegExp(String(search).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    filter.$or = [{ requestNumber: text }, { customerName: text }];
  }
  const [list, total] = await Promise.all([
    Request.find(filter).sort(req.query.sort === "oldest" ? "createdAt" : "-createdAt").skip((page - 1) * 10).limit(10),
    Request.countDocuments(filter),
  ]);
  res.json({ list, pages: Math.max(1, Math.ceil(total / 10)) });
});

// approve, or reassign before collection starts
adminRequests.patch("/:id/assign", async (req, res) => {
  const op = req.body.operatorId && (await findUser(req.body.operatorId));
  if (!op || op.role !== "operator" || op.isActive === false) return bad(res, "Select an active operator");
  const doc = await Request.findOneAndUpdate(
    { _id: req.params.id, status: { $in: OPEN } },
    { status: "APPROVED", operatorId: String(op._id), operatorName: op.name, operatorPhone: op.phone, $unset: { confirmedDate: 1, confirmedSlot: 1 } },
    { new: true }
  );
  if (!doc) return bad(res, "This request cannot be assigned now");
  await notify(doc.customerId, `Request ${doc.requestNumber} approved`);
  await notify(doc.operatorId, `You were assigned ${doc.requestNumber}`);
  res.json(doc);
});

adminRequests.patch("/:id/reject", async (req, res) => {
  const reason = req.body.reason?.trim();
  if (!reason) return bad(res, "Write a reason");
  const doc = await Request.findOneAndUpdate({ _id: req.params.id, status: { $in: OPEN } }, { status: "REJECTED", rejectionReason: reason }, { new: true });
  if (!doc) return bad(res, "This request cannot be rejected now");
  await notify(doc.customerId, `Request ${doc.requestNumber} rejected: ${reason}`);
  res.json(doc);
});