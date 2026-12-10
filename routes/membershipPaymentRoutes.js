const express = require("express");
const { verifyPayment, razorpayWebhook, createMembershipOrder, verifyMembershipPayment, getMembershipPaymentStatus, razorpayCallback } = require("../Controller/membershipPaymentController");
const authenticateUser = require("../middleware/authMiddleware");
const membershipPaymentRoutes = express.Router();

membershipPaymentRoutes.post(
  "/create-order",
  authenticateUser,
  createMembershipOrder
);

// membershipPaymentRoutes.post(
//   "/razorpay-webhook",
//   razorpayWebhook
// );

// membershipPaymentRoutes.post(
//   "/verify-payment",
//   authenticateUser,
//   verifyPayment
// );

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


membershipPaymentRoutes.post("/verify-payment", authenticateUser, verifyMembershipPayment);
membershipPaymentRoutes.get("/status/:orderId", authenticateUser, getMembershipPaymentStatus);

// Razorpay -> your server (NO auth middleware; security = signature check)
membershipPaymentRoutes.post(
  "/callback",
  express.urlencoded({ extended: true }), // Razorpay posts a form here
  razorpayCallback
);
membershipPaymentRoutes.post("/webhook", razorpayWebhook);

module.exports = membershipPaymentRoutes;



/**
 * routes/membershipPayments.routes.js
 *
 * ---------------------------------------------------------------
 * IMPORTANT — in app.js, replace your plain `app.use(express.json())`
 * with this, so the webhook can verify the signature on the RAW body:
 *
 *   app.use(
 *     express.json({
 *       verify: (req, _res, buf) => {
 *         req.rawBody = buf; // Buffer of the exact bytes Razorpay sent
 *       }
 *     })
 *   );
 *
 *   app.use("/membership-payments", require("./routes/membershipPayments.routes"));
 * ---------------------------------------------------------------
 */







