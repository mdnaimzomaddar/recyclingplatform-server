import { Router } from "express";
import { requireAuth, requireRole } from "./auth.js";
import Request from "./models/Request.js";

export function crud(Model, fields, usedField) {
  const router = Router();
  router.use(requireAuth, requireRole("admin"));
  const pick = (body) => Object.fromEntries(fields.filter((f) => f in body).map((f) => [f, body[f]]));

  router.get("/", async (req, res) => res.json(await Model.find().sort("-createdAt")));
  router.post("/", async (req, res) => res.status(201).json(await Model.create(pick(req.body))));
  router.put("/:id", async (req, res) => {
    const doc = await Model.findByIdAndUpdate(req.params.id, pick(req.body), { new: true, runValidators: true });
    doc ? res.json(doc) : res.status(404).json({ message: "Not found" });
  });
  router.delete("/:id", async (req, res) => {
    if (await Request.exists({ [usedField]: req.params.id })) {
      await Model.findByIdAndUpdate(req.params.id, { isActive: false });
      return res.json({ message: "Already in use, so it was deactivated" });
    }
    await Model.findByIdAndDelete(req.params.id);
    res.json({ message: "Deleted" });
  });
  return router;
}