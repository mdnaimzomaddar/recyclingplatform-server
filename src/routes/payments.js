import { Router } from "express";
import { randomBytes } from "node:crypto";
import { requireAuth, requireRole } from "../auth.js";
import Request from "../models/Request.js";
import Transaction from "../models/Transaction.js";
import { notify } from "../models/Notification.js";

const router = Router();
const SSL = "https://sandbox.sslcommerz.com";
const customer = [requireAuth, requireRole("customer")];
const back = (res, tranId) => res.redirect(303, `${process.env.CLIENT_URL}/dashboard/payments/result?tran=${encodeURIComponent(tranId || "")}`);

router.get("/", customer, async (req, res) => {
  res.json(await Transaction.find({ customerId: req.user.id }).sort("-createdAt"));
});

router.post("/init/:id", customer, async (req, res) => {
  const r = await Request.findOne({ _id: req.params.id, customerId: req.user.id, status: "AWAITING_PAYMENT", paymentStatus: { $ne: "PAID" } });
  if (!r) return res.status(400).json({ message: "This request is not waiting for payment" });
  const tranId = "T" + randomBytes(12).toString("hex");
  await Transaction.create({ tranId, requestId: r._id, requestNumber: r.requestNumber, customerId: r.customerId, amount: r.finalFee });
  const api = `${process.env.SERVER_URL}/api/payments`;
  const response = await fetch(`${SSL}/gwprocess/v4/api.php`, {
    method: "POST",
    body: new URLSearchParams({
      store_id: process.env.SSL_STORE_ID, store_passwd: process.env.SSL_STORE_PASSWD,
      total_amount: r.finalFee, currency: "BDT", tran_id: tranId,
      success_url: `${api}/success`, fail_url: `${api}/fail`, cancel_url: `${api}/cancel`, ipn_url: `${api}/ipn`,
      cus_name: r.customerName, cus_email: r.customerEmail, cus_phone: r.customerPhone || "01700000000",
      cus_add1: r.address, cus_city: r.areaName, cus_country: "Bangladesh",
      shipping_method: "NO", product_name: "Waste collection", product_category: "Service", product_profile: "general",
    }),
  });
  const data = await response.json();
  if (data.status !== "SUCCESS") {
    await Transaction.updateOne({ tranId }, { status: "FAILED" });
    return res.status(502).json({ message: data.failedreason || "Payment gateway error" });
  }
  await Request.updateOne({ _id: r._id, paymentStatus: { $ne: "PAID" } }, { paymentStatus: "PENDING" });
  res.json({ url: data.GatewayPageURL });
});

// never trust the redirect: ask SSLCommerz
async function verify({ val_id, tran_id }) {
  const tx = await Transaction.findOne({ tranId: String(tran_id) });
  if (!tx || !val_id) return;
  const query = new URLSearchParams({ val_id, store_id: process.env.SSL_STORE_ID, store_passwd: process.env.SSL_STORE_PASSWD, format: "json" });
  const v = await (await fetch(`${SSL}/validator/api/validationserverAPI.php?${query}`)).json();
  const valid = ["VALID", "VALIDATED"].includes(v.status) && v.tran_id === tx.tranId &&
    Number(v.currency_amount ?? v.amount) === tx.amount && v.currency_type === "BDT" && v.risk_level !== "1";
  if (!valid) return;
  if (tx.status !== "SUCCESS") {
    try {
      await Transaction.updateOne({ _id: tx._id, status: { $ne: "SUCCESS" } },
        { status: "SUCCESS", method: v.card_type, bankTranId: v.bank_tran_id, paidAt: new Date() });
    } catch (error) {
      if (error.code !== 11000) throw error;
      return Transaction.updateOne({ _id: tx._id }, { status: "DUPLICATE" });
    }
  }
  const paid = await Request.findOneAndUpdate(
    { _id: tx.requestId, status: "AWAITING_PAYMENT", paymentStatus: { $ne: "PAID" } },
    { status: "PAID", paymentStatus: "PAID" }, { new: true }
  );
  if (paid) {
    await notify(paid.customerId, `Payment completed for ${paid.requestNumber}`);
    await notify(paid.operatorId, `${paid.requestNumber} is paid. Record recycling.`);
  }
}

async function stop(tranId, status) {
  const tx = await Transaction.findOneAndUpdate({ tranId: String(tranId), status: "PENDING" }, { status });
  if (tx) await Request.updateOne({ _id: tx.requestId, paymentStatus: { $ne: "PAID" } }, { paymentStatus: status === "FAILED" ? "FAILED" : "UNPAID" });
}

router.post("/success", async (req, res) => { await verify(req.body); back(res, req.body.tran_id); });
router.post("/ipn", async (req, res) => { await verify(req.body); res.sendStatus(200); });
router.post("/fail", async (req, res) => { await stop(req.body.tran_id, "FAILED"); back(res, req.body.tran_id); });
router.post("/cancel", async (req, res) => { await stop(req.body.tran_id, "CANCELLED"); back(res, req.body.tran_id); });

export default router;