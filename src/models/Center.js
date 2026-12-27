import mongoose from "mongoose";

export default mongoose.model("Center", new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  city: { type: String, required: true },
  description: { type: String, required: true },
  isActive: { type: Boolean, default: true },
}, { timestamps: true }));