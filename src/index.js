import express from "express";
import cors from "cors";
import mongoose from "mongoose";
import { requireAuth, requireRole } from "./auth.js";
import { crud } from "./crud.js";
import Category from "./models/Category.js";
import Area from "./models/Area.js";
import Request from "./models/Request.js";
import { requests, adminRequests } from "./routes/requests.js";
import operator from "./routes/operator.js";
import payments from "./routes/payments.js";
import Center from "./models/Center.js";
import stats from "./routes/stats.js";
import chat from "./routes/chat.js";
import notifications from "./routes/notifications.js";

const app = express();
app.use(cors({ origin: process.env.CLIENT_URL }));
app.use(express.json());
app.use(express.urlencoded({ extended: false }));

app.get("/", (req, res) => res.json({ message: "Waste API running" }));
app.get("/api/me", requireAuth, (req, res) => res.json(req.user));
app.get("/api/categories", async (req, res) => res.json(await Category.find({ isActive: true }).sort("name")));
app.get("/api/areas", async (req, res) => res.json(await Area.find({ isActive: true }).sort("name")));

app.use("/api/admin/categories", crud(Category, ["name", "description", "image", "examples", "pricePerKg", "isActive"], "items.category"));
app.use("/api/admin/areas", crud(Area, ["name", "city", "description", "isActive"], "area"));

app.get("/api/admin/operators/:id/requests", requireAuth, requireRole("admin"), async (req, res) => {
  res.json(await Request.find({ operatorId: req.params.id }).sort("-createdAt"));
});

app.use("/api/requests", requests);
app.use("/api/admin/requests", adminRequests);
app.use("/api/operator", operator);
app.use("/api/payments", payments);
app.get("/api/centers", async (req, res) => res.json(await Center.find({ isActive: true }).sort("name")));
app.use("/api/admin/centers", crud(Center, ["name", "city", "description", "isActive"], "items.center"));
app.use("/api/admin/stats", stats);
app.use("/api/chat", chat);
app.use("/api/notifications", notifications);
app.use((err, req, res, next) => {
  const message = err.code === 11000 ? "This name already exists" : err.message;
  res.status(400).json({ message });
});

await mongoose.connect(process.env.MONGODB_URI);
const port = process.env.PORT || 5000;
app.listen(port, () => console.log(`Server: http://localhost:${port}`));