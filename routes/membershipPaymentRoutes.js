const express = require("express");
const { verifyPayment, razorpayWebhook, createMembershipOrder } = require("../Controller/membershipPaymentController");
const authenticateUser = require("../middleware/authMiddleware");
const membershipPaymentRoutes = express.Router();

membershipPaymentRoutes.post(
  "/create-order",
  authenticateUser,
  createMembershipOrder
);

membershipPaymentRoutes.post(
  "/webhook",
  express.raw({ type: "application/json" }),
  razorpayWebhook
);

membershipPaymentRoutes.post(
  "/verify-payment",
  authenticateUser,
  verifyPayment
);

// membershipPaymentRoutes.get(
//   "/my-payments",
//   getMyPayments
// );

// membershipPaymentRoutes.get(
//   "/:payment_id",
//   getPaymentById
// );

// membershipPaymentRoutes.post(
//   "/:payment_id/refund",
//   refundPayment
// );

module.exports = membershipPaymentRoutes;
