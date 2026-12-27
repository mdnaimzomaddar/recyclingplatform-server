import mongoose from "mongoose";

const Notification = mongoose.model("Notification", new mongoose.Schema(
  { userId: String, message: String, read: { type: Boolean, default: false } },
  { timestamps: true }
));
export const notify = (userId, message) => Notification.create({ userId, message });
export default Notification;