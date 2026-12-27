import mongoose from "mongoose";

const schema = new mongoose.Schema({
  tranId: { type: String, unique: true },
  requestId: { type: mongoose.Schema.Types.ObjectId, ref: "Request" },
  requestNumber: String,
  customerId: String,
  amount: Number,
  method: String,
  bankTranId: String,
  paidAt: Date,
  status: { type: String, default: "PENDING", enum: ["PENDING", "SUCCESS", "FAILED", "CANCELLED", "DUPLICATE"] },
}, { timestamps: true });

// only one successful payment per request
schema.index({ requestId: 1 }, { unique: true, partialFilterExpression: { status: "SUCCESS" } });

export default mongoose.model("Transaction", schema);