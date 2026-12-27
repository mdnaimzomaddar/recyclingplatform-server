import { Router } from "express";
import { requireAuth, requireRole } from "../auth.js";
import Category from "../models/Category.js";

const router = Router();

router.post("/", requireAuth, requireRole("customer"), async (req, res) => {
  const messages = (Array.isArray(req.body.messages) ? req.body.messages : []).slice(-9);
  if (!messages.length || messages.some((m) => typeof m.text !== "string" || !m.text.trim() || m.text.length > 2000))
    return res.status(400).json({ message: "Write a message under 2000 characters" });

  const categories = await Category.find({ isActive: true });
  const system = `You are the waste and recycling assistant of EcoCollect.
Accepted categories: ${categories.map((c) => `${c.name} (${c.examples.join(", ")}), BDT ${c.pricePerKg}/kg`).join("; ")}.
Process: customer submits a request, admin approves it, operator schedules and collects, the final fee uses actual weight, customer pays online, waste is sorted and recycled.
To request: Dashboard > Request pickup.
Explain categories, recycling of plastic, paper, glass and metal, and waste reduction. Keep answers short, in the user's language.
You cannot see user records, payments or statistics. Never invent them.`;

  try {
    const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${process.env.GEMINI_MODEL}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": process.env.GEMINI_API_KEY },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: messages.map((m) => ({ role: m.role === "model" ? "model" : "user", parts: [{ text: m.text }] })),
      }),
    });
    const data = await response.json();
    const reply = data.candidates?.[0]?.content?.parts?.filter((p) => !p.thought).map((p) => p.text).join("");
    if (!response.ok || !reply) throw new Error(data.error?.message || "Empty reply");
    res.json({ reply });
  } catch (error) {
    console.error("Gemini:", error.message);
    res.status(502).json({ message: "The assistant is not available right now. Try again." });
  }
});

export default router;