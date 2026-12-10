// const crypto = require("crypto");
// const pool = require("../db/db");
// const razorpay = require("../config/razorpay");

// const calculateMembershipAmount = async (planId, subscriptionType) => {
//   try {
//     const planResult = await pool.query(
//       `SELECT
//           id,
//           plan_name,
//           monthly_price,
//           yearly_price,
//           yearly_discount_percentage
//        FROM tbl_membership_plans
//        WHERE id = $1
//          AND status = 'ACTIVE'`,
//       [planId]
//     );

//     if (planResult.rows.length === 0) {
//       return {
//         success: false,
//         statusCode: 404,
//         message: "Active membership plan not found"
//       };
//     }

//     const plan = planResult.rows[0];

//     let baseAmount;
//     let discountAmount = 0;

//     if (subscriptionType === "MONTHLY") {
//       baseAmount = Number(plan.monthly_price);
//     } else if (subscriptionType === "YEARLY") {
//       baseAmount = Number(plan.yearly_price);

//       const discountPercentage =
//         Number(plan.yearly_discount_percentage) || 0;

//       discountAmount =
//         baseAmount * discountPercentage / 100;
//     } else {
//       return {
//         success: false,
//         statusCode: 400,
//         message: "Valid subscription type is required"
//       };
//     }

//     if (!Number.isFinite(baseAmount) || baseAmount < 0) {
//       return {
//         success: false,
//         statusCode: 500,
//         message: "Invalid membership plan price configuration"
//       };
//     }

//     discountAmount = Math.round(discountAmount * 100) / 100;

//     const taxableAmount = Math.max(
//       baseAmount - discountAmount,
//       0
//     );

//     const taxPercentage =
//       Number(process.env.MEMBERSHIP_TAX_PERCENT || 0);

//     const taxAmount =
//       Math.round(taxableAmount * taxPercentage) / 100;

//     const payableAmount =
//       Math.round(
//         (taxableAmount + taxAmount) * 100
//       ) / 100;

//     return {
//       success: true,
//       statusCode: 200,
//       message: "Membership amount calculated successfully",
//       data: {
//         plan_id: plan.id,
//         plan_name: plan.plan_name,
//         subscription_type: subscriptionType,
//         base_amount: baseAmount,
//         discount_amount: discountAmount,
//         tax_amount: taxAmount,
//         payable_amount: payableAmount,
//         currency: "INR"
//       }
//     };
//   } catch (error) {
//     console.error("Calculate membership amount error:", error);

//     return {
//       success: false,
//       statusCode: 500,
//       message: "Failed to calculate membership amount"
//     };
//   }
// };

// exports.createMembershipOrder = async (req, res) => {
//   try {
//     const userId = req.user.user_id;
//     const { plan_id, subscription_type } = req.body || {};

//     const planId = Number(plan_id);

//     if (!Number.isInteger(planId) || planId <= 0) {
//       return res.status(400).json({
//         statusCode: 400,
//         message: "Valid membership plan ID is required"
//       });
//     }

//     const subscriptionType = String(subscription_type || "")
//       .trim()
//       .toUpperCase();

//     if (!["MONTHLY", "YEARLY"].includes(subscriptionType)) {
//       return res.status(400).json({
//         statusCode: 400,
//         message: "Valid subscription type is required"
//       });
//     }

//     const amountResult = await calculateMembershipAmount(
//       planId,
//       subscriptionType
//     );

//     if (!amountResult.success) {
//       return res.status(amountResult.statusCode).json(amountResult);
//     }

//     const amountData = amountResult.data;

//     if (!amountData || amountData.success === false) {
//       const statusCode = amountData?.statusCode || 400;

//       return res.status(statusCode).json({
//         statusCode,
//         message: amountData?.message || "Failed to calculate membership amount"
//       });
//     }

//     const payableAmount = Number(amountData.payable_amount);

//     if (!Number.isFinite(payableAmount) || payableAmount <= 0) {
//       return res.status(400).json({
//         statusCode: 400,
//         message: "Invalid membership payable amount"
//       });
//     }

//     const amountInPaise = Math.round(payableAmount * 100);

//     if (!Number.isInteger(amountInPaise) || amountInPaise < 100) {
//       return res.status(400).json({
//         statusCode: 400,
//         message: "Payment amount must be at least ₹1"
//       });
//     }

//     const currency = amountData.currency || "INR";

//     const pendingResult = await pool.query(
//       `SELECT
//           payment_id,
//           gateway_order_id,
//           payable_amount,
//           currency
//        FROM tbl_membership_payments
//        WHERE user_id = $1
//          AND plan_id = $2
//          AND subscription_type = $3
//          AND payment_gateway = 'RAZORPAY'
//          AND payment_status = 'PENDING'
//        ORDER BY created_at DESC
//        LIMIT 1`,
//       [userId, amountData.plan_id, subscriptionType]
//     );

//     if (pendingResult.rows.length > 0) {
//       const pendingPayment = pendingResult.rows[0];

//       const existingAmount = Math.round(
//         Number(pendingPayment.payable_amount) * 100
//       );

//       if (
//         pendingPayment.gateway_order_id &&
//         existingAmount === amountInPaise &&
//         pendingPayment.currency === currency
//       ) {
//         const existingOrder = await razorpay.orders.fetch(
//           pendingPayment.gateway_order_id
//         );

//         if (
//           existingOrder.status === "created" &&
//           existingOrder.amount === amountInPaise &&
//           existingOrder.currency === currency
//         ) {
//           return res.status(200).json({
//             statusCode: 200,
//             message: "Existing Razorpay order retrieved successfully",
//             data: {
//               payment_id: pendingPayment.payment_id,
//               razorpay_order_id: existingOrder.id,
//               razorpay_key_id: process.env.RAZORPAY_KEY_ID,
//               amount: existingOrder.amount,
//               currency: existingOrder.currency,
//               membership: amountData
//             }
//           });
//         }

//         if (existingOrder.status === "paid") {
//           return res.status(409).json({
//             statusCode: 409,
//             message: "Payment is already completed. Please refresh your membership status."
//           });
//         }
//       }
//     }

//     const receipt = `mem_${userId}_${Date.now()}`;

//     const gatewayOrder = await razorpay.orders.create({
//       amount: amountInPaise,
//       currency,
//       receipt,
//       notes: {
//         user_id: String(userId),
//         plan_id: String(planId),
//         subscription_type: subscriptionType
//       },
//     });

//     const paymentResult = await pool.query(
//       `INSERT INTO tbl_membership_payments (
//           user_id,
//           plan_id,
//           subscription_type,
//           amount,
//           base_amount,
//           discount_amount,
//           tax_amount,
//           payable_amount,
//           currency,
//           payment_gateway,
//           gateway_order_id,
//           gateway_status,
//           payment_status
//        )
//        VALUES (
//           $1, $2, $3, $4, $5, $6, $7, $8,
//           $9, 'RAZORPAY', $10, 'created', 'PENDING'
//        )
//        RETURNING payment_id`,
//       [
//         userId,
//         amountData.plan_id,
//         subscriptionType,
//         payableAmount,
//         amountData.base_amount,
//         amountData.discount_amount,
//         amountData.tax_amount,
//         payableAmount,
//         currency,
//         gatewayOrder.id
//       ]
//     );

//     return res.status(201).json({
//       statusCode: 201,
//       message: "Razorpay order created successfully",
//       data: {
//         payment_id: paymentResult.rows[0].payment_id,
//         razorpay_order_id: gatewayOrder.id,
//         razorpay_key_id: process.env.RAZORPAY_KEY_ID,
//         amount: gatewayOrder.amount,
//         currency: gatewayOrder.currency,
//         membership: amountData
//       }
//     });
//   } catch (error) {
//     console.error("Create Razorpay order error:", error);

//     return res.status(500).json({
//       statusCode: 500,
//       message: "Failed to create payment order"
//     });
//   }
// };



// const addMembershipPeriod = (date, subscriptionType) => {
//   const result = new Date(date);
//   const originalDay = result.getDate();

//   result.setDate(1);

//   if (subscriptionType === "MONTHLY") {
//     result.setMonth(result.getMonth() + 1);
//   } else if (subscriptionType === "YEARLY") {
//     result.setFullYear(result.getFullYear() + 1);
//   }

//   const lastDay = new Date(
//     result.getFullYear(),
//     result.getMonth() + 1,
//     0
//   ).getDate();

//   result.setDate(Math.min(originalDay, lastDay));

//   return result;
// };

// // exports.razorpayWebhook = async (req, res) => {
// //   let client;

// //   try {
// //     const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET;
// //     const signature = req.headers["x-razorpay-signature"];

// //     if (
// //       !webhookSecret ||
// //       !signature ||
// //       !Buffer.isBuffer(req.body) ||
// //       !/^[a-fA-F0-9]{64}$/.test(signature)
// //     ) {
// //       return res.status(400).json({
// //         success: false,
// //         statusCode: 400,
// //         message: "Invalid webhook request"
// //       });
// //     }

// //     const expectedSignature = crypto
// //       .createHmac("sha256", webhookSecret)
// //       .update(req.body)
// //       .digest("hex");

// //     const receivedBuffer = Buffer.from(signature, "hex");
// //     const expectedBuffer = Buffer.from(expectedSignature, "hex");

// //     if (
// //       receivedBuffer.length !== expectedBuffer.length ||
// //       !crypto.timingSafeEqual(receivedBuffer, expectedBuffer)
// //     ) {
// //       return res.status(400).json({
// //         success: false,
// //         statusCode: 400,
// //         message: "Invalid webhook signature"
// //       });
// //     }

// //     const webhookData = JSON.parse(req.body.toString());
// //     const event = webhookData.event;

// //     if (!["payment.captured", "payment.failed"].includes(event)) {
// //       return res.status(200).json({
// //         success: true,
// //         statusCode: 200,
// //         message: "Webhook event ignored"
// //       });
// //     }

// //     const paymentEntity = webhookData.payload?.payment?.entity;

// //     if (!paymentEntity?.id || !paymentEntity?.order_id) {
// //       return res.status(400).json({
// //         success: false,
// //         statusCode: 400,
// //         message: "Invalid payment details"
// //       });
// //     }

// //     const {
// //       id: gatewayPaymentId,
// //       order_id: gatewayOrderId,
// //       amount,
// //       currency,
// //       method,
// //       acquirer_data,
// //       error_code,
// //       error_description,
// //       error_reason
// //     } = paymentEntity;

// //     const paymentMethod = method || null;

// //     const transactionId =
// //       acquirer_data?.upi_transaction_id ||
// //       acquirer_data?.rrn ||
// //       acquirer_data?.auth_code ||
// //       null;

// //     client = await pool.connect();

// //     await client.query("BEGIN");

// //     const paymentResult = await client.query(
// //       `SELECT *
// //        FROM tbl_membership_payments
// //        WHERE gateway_order_id = $1
// //        FOR UPDATE`,
// //       [gatewayOrderId]
// //     );

// //     if (paymentResult.rowCount === 0) {
// //       await client.query("ROLLBACK");

// //       return res.status(200).json({
// //         success: true,
// //         statusCode: 200,
// //         message: "Payment order not found. Webhook ignored"
// //       });
// //     }

// //     const payment = paymentResult.rows[0];

// //     const expectedAmount = Math.round(
// //       Number(payment.payable_amount) * 100
// //     );

// //     if (
// //       Number(amount) !== expectedAmount ||
// //       currency !== payment.currency
// //     ) {
// //       await client.query("ROLLBACK");

// //       return res.status(200).json({
// //         success: true,
// //         statusCode: 200,
// //         message: "Payment amount or currency mismatch"
// //       });
// //     }

// //     const attemptStatus =
// //       event === "payment.captured" ? "captured" : "failed";

// //     await client.query(
// //       `INSERT INTO tbl_membership_payment_attempts (
// //          payment_id,
// //          gateway_payment_id,
// //          gateway_status,
// //          amount,
// //          currency,
// //          error_code,
// //          error_description,
// //          error_reason
// //        )
// //        VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
// //        ON CONFLICT (gateway_payment_id)
// //        DO UPDATE SET
// //          gateway_status = EXCLUDED.gateway_status,
// //          error_code = EXCLUDED.error_code,
// //          error_description = EXCLUDED.error_description,
// //          error_reason = EXCLUDED.error_reason,
// //          updated_at = CURRENT_TIMESTAMP`,
// //       [
// //         payment.payment_id,
// //         gatewayPaymentId,
// //         attemptStatus,
// //         Number(amount) / 100,
// //         currency,
// //         error_code || null,
// //         error_description || null,
// //         error_reason || null
// //       ]
// //     );

// //     if (event === "payment.failed") {
// //       if (payment.payment_status !== "SUCCESS") {
// //         await client.query(
// //           `UPDATE tbl_membership_payments
// //            SET gateway_payment_id = $1,
// //                gateway_status = 'failed',
// //                payment_status = 'FAILED',
// //                payment_method = $2,
// //                transaction_id = $3,
// //                gateway_error_code = $4,
// //                gateway_error_description = $5,
// //                failure_reason = $6,
// //                updated_at = CURRENT_TIMESTAMP
// //            WHERE payment_id = $7`,
// //           [
// //             gatewayPaymentId,
// //             paymentMethod,
// //             transactionId,
// //             error_code || null,
// //             error_description || null,
// //             error_reason || null,
// //             payment.payment_id
// //           ]
// //         );
// //       }

// //       await client.query("COMMIT");

// //       return res.status(200).json({
// //         success: true,
// //         statusCode: 200,
// //         message: "Failed payment attempt recorded"
// //       });
// //     }

// //     if (payment.payment_status === "SUCCESS") {
// //       await client.query("COMMIT");

// //       return res.status(200).json({
// //         success: true,
// //         statusCode: 200,
// //         message: "Payment already processed"
// //       });
// //     }

// //     if (!["MONTHLY", "YEARLY"].includes(payment.subscription_type)) {
// //       await client.query("ROLLBACK");

// //       return res.status(200).json({
// //         success: true,
// //         statusCode: 200,
// //         message: "Invalid subscription type"
// //       });
// //     }

// //     await client.query(
// //       `SELECT pg_advisory_xact_lock($1::bigint)`,
// //       [payment.user_id]
// //     );

// //     const previousMembershipResult = await client.query(
// //       `SELECT *
// //        FROM tbl_user_memberships
// //        WHERE user_id = $1
// //          AND plan_id = $2
// //          AND status <> 'CANCELLED'
// //        ORDER BY expiry_date DESC, id DESC
// //        LIMIT 1
// //        FOR UPDATE`,
// //       [payment.user_id, payment.plan_id]
// //     );

// //     const previousMembership =
// //       previousMembershipResult.rows[0] || null;

// //     const today = new Date();

// //     const previousExpiryDate = previousMembership
// //       ? new Date(previousMembership.expiry_date)
// //       : null;

// //     const newStartDate =
// //       previousExpiryDate && previousExpiryDate > today
// //         ? previousExpiryDate
// //         : today;

// //     const newExpiryDate = addMembershipPeriod(
// //       newStartDate,
// //       payment.subscription_type
// //     );

// //     const membershipStatus =
// //       newStartDate > today ? "UPCOMING" : "ACTIVE";

// //     const membershipResult = await client.query(
// //       `INSERT INTO tbl_user_memberships (
// //          user_id,
// //          plan_id,
// //          subscription_type,
// //          amount,
// //          start_date,
// //          expiry_date,
// //          status,
// //          payment_id,
// //          renewed_from_membership_id
// //        )
// //        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
// //        RETURNING id`,
// //       [
// //         payment.user_id,
// //         payment.plan_id,
// //         payment.subscription_type,
// //         payment.payable_amount,
// //         newStartDate,
// //         newExpiryDate,
// //         membershipStatus,
// //         payment.payment_id,
// //         previousMembership?.id || null
// //       ]
// //     );

// //     const membershipId = membershipResult.rows[0].id;

// //     await client.query(
// //       `UPDATE tbl_membership_payments
// //        SET membership_id = $1,
// //            gateway_payment_id = $2,
// //            gateway_status = 'captured',
// //            payment_status = 'SUCCESS',
// //            payment_method = $3,
// //            transaction_id = $4,
// //            gateway_error_code = NULL,
// //            gateway_error_description = NULL,
// //            failure_reason = NULL,
// //            paid_at = CURRENT_TIMESTAMP,
// //            updated_at = CURRENT_TIMESTAMP
// //        WHERE payment_id = $5`,
// //       [
// //         membershipId,
// //         gatewayPaymentId,
// //         paymentMethod,
// //         transactionId,
// //         payment.payment_id
// //       ]
// //     );

// //     await client.query("COMMIT");

// //     return res.status(200).json({
// //       success: true,
// //       statusCode: 200,
// //       message: "Payment captured and membership activated successfully",
// //       data: {
// //         membership_id: membershipId,
// //         renewed_from_membership_id: previousMembership?.id || null,
// //         membership_status: membershipStatus,
// //         start_date: newStartDate,
// //         expiry_date: newExpiryDate
// //       }
// //     });
// //   } catch (error) {
// //     if (client) {
// //       await client.query("ROLLBACK").catch(() => { });
// //     }

// //     console.error("Razorpay webhook error:", error);

// //     return res.status(500).json({
// //       success: false,
// //       statusCode: 500,
// //       message: "Unable to process Razorpay webhook"
// //     });
// //   } finally {
// //     if (client) {
// //       client.release();
// //     }
// //   }
// // };

// exports.getPaymentStatus = async (req, res) => {
//   try {
//     const userId = req.user.user_id;
//     const paymentId = Number(req.params.payment_id);

//     if (!Number.isInteger(paymentId) || paymentId <= 0) {
//       return res.status(400).json({
//         statusCode: 400,
//         message: "Valid payment ID is required"
//       });
//     }

//     const result = await pool.query(
//       `
//         SELECT
//           payment_id,
//           gateway_order_id,
//           gateway_payment_id,
//           plan_id,
//           subscription_type,
//           payable_amount,
//           currency,
//           payment_status,
//           membership_id,
//           paid_at
//         FROM tbl_membership_payments
//         WHERE payment_id = $1
//           AND user_id = $2
//       `,
//       [paymentId, userId]
//     );

//     if (result.rows.length === 0) {
//       return res.status(404).json({
//         statusCode: 404,
//         message: "Payment record not found"
//       });
//     }

//     return res.status(200).json({
//       statusCode: 200,
//       message: "Payment status retrieved successfully",
//       data: result.rows[0]
//     });

//   } catch (error) {
//     console.error("Get Payment Status Error:", error);

//     return res.status(500).json({
//       statusCode: 500,
//       message: "Internal server error"
//     });
//   }
// };




// function hmacHex(secret, message) {
//   return crypto.createHmac("sha256", secret).update(message).digest("hex");
// }

// function safeEqual(a, b) {
//   const bufA = Buffer.from(String(a || ""), "utf8");
//   const bufB = Buffer.from(String(b || ""), "utf8");
//   return bufA.length === bufB.length && crypto.timingSafeEqual(bufA, bufB);
// }

// // Checkout (handler / callback_url) signature = HMAC_SHA256(order_id + "|" + payment_id, KEY_SECRET)
// function isValidCheckoutSignature(orderId, paymentId, signature) {
//   const expected = hmacHex(
//     process.env.RAZORPAY_KEY_SECRET,
//     `${orderId}|${paymentId}`
//   );
//   return safeEqual(expected, signature);
// }

// // Webhook signature = HMAC_SHA256(raw request body, WEBHOOK_SECRET)
// function isValidWebhookSignature(rawBody, signature) {
//   if (!rawBody || !signature) return false;
//   const expected = hmacHex(process.env.RAZORPAY_WEBHOOK_SECRET, rawBody);
//   return safeEqual(expected, signature);
// }

// /* ------------------------------------------------------------------ */
// /* Shared business logic (used by verify, callback AND webhook)        */
// /* All three can arrive for the same payment, so this must be          */
// /* idempotent: row lock + "already SUCCESS" check.                     */
// /* ------------------------------------------------------------------ */

// async function activateMembership(client, payment) {
//   const duration = payment.subscription_type === "YEARLY" ? "1 year" : "1 month";

//   const { rows: active } = await client.query(
//     `SELECT membership_id, plan_id, end_date
//        FROM tbl_user_memberships
//       WHERE user_id = $1
//         AND status = 'ACTIVE'
//         AND end_date > NOW()
//       ORDER BY end_date DESC
//       FOR UPDATE`,
//     [payment.user_id]
//   );

//   let startDate = new Date();

//   if (active.length > 0) {
//     const latest = active[0];

//     if (Number(latest.plan_id) === Number(payment.plan_id)) {
//       // Renewal of the same plan: new period starts when the current one ends
//       startDate = new Date(latest.end_date);
//     } else {
//       // Plan change: close current membership(s) and start the new one now.
//       // Change this if your business rule is different (e.g. pro-rata upgrade).
//       await client.query(
//         `UPDATE tbl_user_memberships
//             SET status = 'REPLACED', updated_at = NOW()
//           WHERE user_id = $1 AND status = 'ACTIVE'`,
//         [payment.user_id]
//       );
//     }
//   }

//   const { rows } = await client.query(
//     `INSERT INTO tbl_user_memberships (
//         user_id, plan_id, subscription_type, payment_id,
//         start_date, end_date, status
//      )
//      VALUES (
//         $1, $2, $3, $4,
//         $5::timestamptz, $5::timestamptz + $6::interval, 'ACTIVE'
//      )
//      ON CONFLICT (payment_id) DO NOTHING
//      RETURNING *`,
//     [
//       payment.user_id,
//       payment.plan_id,
//       payment.subscription_type,
//       payment.payment_id,
//       startDate.toISOString(),
//       duration
//     ]
//   );

//   return rows[0] || null;
// }

// /**
//  * Marks a membership payment SUCCESS and activates the membership.
//  * gatewayPayment = Razorpay payment entity (from payments.fetch or webhook payload)
//  */
// async function markPaymentSuccess({
//   orderId,
//   gatewayPayment,
//   signature = null,
//   source,
//   userId = null
// }) {
//   const client = await pool.connect();

//   try {
//     await client.query("BEGIN");

//     const { rows } = await client.query(
//       `SELECT *
//          FROM tbl_membership_payments
//         WHERE gateway_order_id = $1
//           AND payment_gateway = 'RAZORPAY'
//         FOR UPDATE`,
//       [orderId]
//     );

//     if (rows.length === 0) {
//       await client.query("ROLLBACK");
//       return { ok: false, code: "NOT_FOUND" };
//     }

//     const payment = rows[0];

//     if (userId !== null && String(payment.user_id) !== String(userId)) {
//       await client.query("ROLLBACK");
//       return { ok: false, code: "FORBIDDEN" };
//     }

//     if (payment.payment_status === "SUCCESS") {
//       await client.query("COMMIT");
//       return { ok: true, code: "ALREADY_PROCESSED", payment };
//     }

//     const expectedPaise = Math.round(Number(payment.payable_amount) * 100);

//     if (
//       gatewayPayment.order_id !== orderId ||
//       Number(gatewayPayment.amount) !== expectedPaise ||
//       gatewayPayment.currency !== payment.currency
//     ) {
//       await client.query("ROLLBACK");
//       return { ok: false, code: "AMOUNT_MISMATCH" };
//     }

//     await client.query(
//       `UPDATE tbl_membership_payments
//           SET payment_status     = 'SUCCESS',
//               gateway_status     = $2,
//               gateway_payment_id = $3,
//               gateway_signature  = COALESCE($4, gateway_signature),
//               payment_method     = $5,
//               payment_source     = $6,
//               failure_reason     = NULL,
//               paid_at            = NOW(),
//               updated_at         = NOW()
//         WHERE payment_id = $1`,
//       [
//         payment.payment_id,
//         gatewayPayment.status,
//         gatewayPayment.id,
//         signature,
//         gatewayPayment.method || null,
//         source
//       ]
//     );

//     const membership = await activateMembership(client, payment);

//     await client.query("COMMIT");
//     return { ok: true, code: "ACTIVATED", payment, membership };
//   } catch (error) {
//     await client.query("ROLLBACK");
//     throw error;
//   } finally {
//     client.release();
//   }
// }

// async function markPaymentFailed({ orderId, gatewayPaymentId = null, reason = null }) {
//   // Never overwrite a SUCCESS. A failed attempt can be followed by a successful
//   // retry on the same order; markPaymentSuccess will then move FAILED -> SUCCESS.
//   await pool.query(
//     `UPDATE tbl_membership_payments
//         SET payment_status     = 'FAILED',
//             gateway_status     = 'failed',
//             gateway_payment_id = COALESCE($2, gateway_payment_id),
//             failure_reason     = $3,
//             updated_at         = NOW()
//       WHERE gateway_order_id = $1
//         AND payment_status IN ('PENDING', 'FAILED')`,
//     [orderId, gatewayPaymentId, reason]
//   );
// }

// function resultToHttp(result) {
//   switch (result.code) {
//     case "ACTIVATED":
//       return { status: 200, message: "Payment verified and membership activated" };
//     case "ALREADY_PROCESSED":
//       return { status: 200, message: "Payment already verified" };
//     case "NOT_FOUND":
//       return { status: 404, message: "Payment order not found" };
//     case "FORBIDDEN":
//       return { status: 403, message: "This payment does not belong to you" };
//     case "AMOUNT_MISMATCH":
//       return { status: 400, message: "Payment amount does not match the order" };
//     default:
//       return { status: 500, message: "Unable to process payment" };
//   }
// }

// /* ------------------------------------------------------------------ */
// /* 1) VERIFY API  — POST /membership-payments/verify-payment (JWT)     */
// /*    Called from Checkout `handler` in the frontend.                  */
// /* ------------------------------------------------------------------ */

// exports.verifyMembershipPayment = async (req, res) => {
//   try {
//     const userId = req.user.user_id;
//     const {
//       razorpay_order_id,
//       razorpay_payment_id,
//       razorpay_signature
//     } = req.body || {};

//     if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
//       return res.status(400).json({
//         statusCode: 400,
//         message: "razorpay_order_id, razorpay_payment_id and razorpay_signature are required"
//       });
//     }

//     if (!isValidCheckoutSignature(razorpay_order_id, razorpay_payment_id, razorpay_signature)) {
//       return res.status(400).json({
//         statusCode: 400,
//         message: "Payment signature verification failed"
//       });
//     }

//     // Never trust the browser for status/amount — ask Razorpay
//     const gatewayPayment = await razorpay.payments.fetch(razorpay_payment_id);

//     if (gatewayPayment.status === "authorized") {
//       // Auto-capture not finished yet; the webhook (payment.captured / order.paid) will complete it
//       return res.status(202).json({
//         statusCode: 202,
//         message: "Payment received and is being confirmed. Please check your membership shortly.",
//         data: { razorpay_order_id, payment_status: "PROCESSING" }
//       });
//     }

//     if (gatewayPayment.status !== "captured") {
//       return res.status(400).json({
//         statusCode: 400,
//         message: `Payment is not successful (status: ${gatewayPayment.status})`
//       });
//     }

//     const result = await markPaymentSuccess({
//       orderId: razorpay_order_id,
//       gatewayPayment,
//       signature: razorpay_signature,
//       source: "VERIFY_API",
//       userId
//     });

//     const { status, message } = resultToHttp(result);

//     return res.status(status).json({
//       statusCode: status,
//       message,
//       data: result.ok
//         ? {
//           payment_id: result.payment.payment_id,
//           razorpay_order_id,
//           razorpay_payment_id,
//           payment_status: "SUCCESS",
//           membership: result.membership || null
//         }
//         : undefined
//     });
//   } catch (error) {
//     console.error("Verify membership payment error:", error);
//     return res.status(500).json({
//       statusCode: 500,
//       message: "Failed to verify payment"
//     });
//   }
// };

// /* ------------------------------------------------------------------ */
// /* 2) CALLBACK URL — POST /membership-payments/callback (NO JWT)       */
// /*    Used only if checkout is opened with callback_url + redirect.    */
// /*    Razorpay POSTs a form (urlencoded) here, then we redirect the    */
// /*    browser to the frontend result page.                             */
// /* ------------------------------------------------------------------ */

// exports.razorpayCallback = async (req, res) => {
//   const redirectTo = (status, orderId, message) => {
//     const params = new URLSearchParams({ status });
//     if (orderId) params.set("order_id", orderId);
//     if (message) params.set("message", message);
//     return res.redirect(303, `${FRONTEND_URL}/membership/payment-status?${params}`);
//   };

//   const body = req.body || {};

//   try {
//     // Failure: Razorpay sends error[code], error[description], error[metadata]
//     if (body.error) {
//       let meta = body.error.metadata || {};
//       if (typeof meta === "string") {
//         try { meta = JSON.parse(meta); } catch { meta = {}; }
//       }

//       if (meta.order_id) {
//         await markPaymentFailed({
//           orderId: meta.order_id,
//           gatewayPaymentId: meta.payment_id,
//           reason: body.error.description || body.error.reason || "Payment failed"
//         });
//       }

//       return redirectTo("failed", meta.order_id, body.error.description);
//     }

//     const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = body;

//     if (
//       !razorpay_order_id ||
//       !razorpay_payment_id ||
//       !isValidCheckoutSignature(razorpay_order_id, razorpay_payment_id, razorpay_signature)
//     ) {
//       return redirectTo("failed", razorpay_order_id, "Signature verification failed");
//     }

//     const gatewayPayment = await razorpay.payments.fetch(razorpay_payment_id);

//     if (gatewayPayment.status === "authorized") {
//       return redirectTo("pending", razorpay_order_id);
//     }

//     if (gatewayPayment.status !== "captured") {
//       return redirectTo("failed", razorpay_order_id, `Payment ${gatewayPayment.status}`);
//     }

//     // No JWT on a browser redirect, so ownership comes from the order row itself
//     const result = await markPaymentSuccess({
//       orderId: razorpay_order_id,
//       gatewayPayment,
//       signature: razorpay_signature,
//       source: "CALLBACK"
//     });

//     return result.ok
//       ? redirectTo("success", razorpay_order_id)
//       : redirectTo("failed", razorpay_order_id, resultToHttp(result).message);
//   } catch (error) {
//     console.error("Razorpay callback error:", error);
//     // Webhook will still finish the job, so show "pending" rather than "failed"
//     return redirectTo("pending", body.razorpay_order_id);
//   }
// };

// /* ------------------------------------------------------------------ */
// /* 3) WEBHOOK — POST /membership-payments/webhook (NO JWT)             */
// /*    Server-to-server from Razorpay. The source of truth: it arrives  */
// /*    even if the user closes the tab before verify/callback runs.     */
// /* ------------------------------------------------------------------ */

// async function handleRefund(refund) {
//   const client = await pool.connect();
//   try {
//     await client.query("BEGIN");

//     const { rows } = await client.query(
//       `UPDATE tbl_membership_payments
//           SET payment_status = 'REFUNDED',
//               gateway_status = 'refunded',
//               updated_at     = NOW()
//         WHERE gateway_payment_id = $1
//         RETURNING payment_id, payable_amount`,
//       [refund.payment_id]
//     );

//     // Full refund -> cancel the membership. Partial refunds: decide your own rule.
//     if (rows.length > 0) {
//       const fullPaise = Math.round(Number(rows[0].payable_amount) * 100);
//       if (Number(refund.amount) >= fullPaise) {
//         await client.query(
//           `UPDATE tbl_user_memberships
//               SET status = 'CANCELLED', updated_at = NOW()
//             WHERE payment_id = $1`,
//           [rows[0].payment_id]
//         );
//       }
//     }

//     await client.query("COMMIT");
//     return rows.length > 0 ? "PROCESSED" : "IGNORED";
//   } catch (error) {
//     await client.query("ROLLBACK");
//     throw error;
//   } finally {
//     client.release();
//   }
// }

// async function handleCapturedPayment(orderId, gatewayPayment) {
//   const result = await markPaymentSuccess({
//     orderId,
//     gatewayPayment,
//     source: "WEBHOOK"
//   });

//   if (result.code === "NOT_FOUND") {
//     // Not a membership order (e.g. a normal product order on the same Razorpay account)
//     return "IGNORED";
//   }

//   if (result.code === "AMOUNT_MISMATCH") {
//     console.error("Webhook amount mismatch for order", orderId);
//     return "AMOUNT_MISMATCH"; // retrying won't fix it, so acknowledge with 200
//   }

//   return "PROCESSED";
// }

// exports.razorpayWebhook = async (req, res) => {
//   const signature = req.get("x-razorpay-signature");
//   const rawBody = req.rawBody; // set by express.json({ verify }) in app.js

//   if (!isValidWebhookSignature(rawBody, signature)) {
//     return res.status(400).json({ message: "Invalid webhook signature" });
//   }

//   const event = req.body;
//   const eventId =
//     req.get("x-razorpay-event-id") ||
//     crypto.createHash("sha256").update(rawBody).digest("hex");

//   try {
//     // Idempotency: Razorpay retries and can deliver the same event more than once
//     const { rows } = await pool.query(
//       `INSERT INTO tbl_razorpay_webhook_events (event_id, event_type, payload, status)
//        VALUES ($1, $2, $3, 'RECEIVED')
//        ON CONFLICT (event_id) DO UPDATE
//           SET attempts = tbl_razorpay_webhook_events.attempts + 1,
//               updated_at = NOW()
//        RETURNING status`,
//       [eventId, event.event, event]
//     );

//     if (["PROCESSED", "IGNORED"].includes(rows[0].status)) {
//       return res.status(200).json({ message: "Duplicate event ignored" });
//     }

//     let outcome = "IGNORED";
//     const paymentEntity = event.payload?.payment?.entity;

//     switch (event.event) {
//       case "order.paid": {
//         const orderEntity = event.payload?.order?.entity;
//         if (orderEntity && paymentEntity) {
//           outcome = await handleCapturedPayment(orderEntity.id, paymentEntity);
//         }
//         break;
//       }

//       case "payment.captured": {
//         if (paymentEntity?.order_id) {
//           outcome = await handleCapturedPayment(paymentEntity.order_id, paymentEntity);
//         }
//         break;
//       }

//       case "payment.failed": {
//         if (paymentEntity?.order_id) {
//           await markPaymentFailed({
//             orderId: paymentEntity.order_id,
//             gatewayPaymentId: paymentEntity.id,
//             reason: paymentEntity.error_description || paymentEntity.error_reason
//           });
//           outcome = "PROCESSED";
//         }
//         break;
//       }

//       case "payment.authorized": {
//         // With auto-capture ON, payment.captured / order.paid follows. Nothing to do.
//         break;
//       }

//       case "refund.processed": {
//         const refundEntity = event.payload?.refund?.entity;
//         if (refundEntity) outcome = await handleRefund(refundEntity);
//         break;
//       }

//       default:
//         break;
//     }

//     await pool.query(
//       `UPDATE tbl_razorpay_webhook_events
//           SET status = $2, processed_at = NOW(), last_error = NULL, updated_at = NOW()
//         WHERE event_id = $1`,
//       [eventId, outcome]
//     );

//     return res.status(200).json({ message: "Webhook processed" });
//   } catch (error) {
//     console.error("Razorpay webhook error:", error);

//     await pool
//       .query(
//         `UPDATE tbl_razorpay_webhook_events
//             SET status = 'FAILED', last_error = $2, updated_at = NOW()
//           WHERE event_id = $1`,
//         [eventId, String(error.message || error)]
//       )
//       .catch(() => { });

//     // Non-2xx makes Razorpay retry later
//     return res.status(500).json({ message: "Webhook processing failed" });
//   }
// };

// /* ------------------------------------------------------------------ */
// /* 4) STATUS API — GET /membership-payments/status/:orderId (JWT)      */
// /*    Frontend polls this after redirect or after a 202 from verify.   */
// /* ------------------------------------------------------------------ */

// exports.getMembershipPaymentStatus = async (req, res) => {
//   try {
//     const { rows } = await pool.query(
//       `SELECT payment_id, gateway_order_id, gateway_payment_id, payment_status,
//               gateway_status, payable_amount, currency, failure_reason, paid_at
//          FROM tbl_membership_payments
//         WHERE gateway_order_id = $1 AND user_id = $2`,
//       [req.params.orderId, req.user.user_id]
//     );

//     if (rows.length === 0) {
//       return res.status(404).json({ statusCode: 404, message: "Payment not found" });
//     }

//     return res.status(200).json({
//       statusCode: 200,
//       message: "Payment status fetched successfully",
//       data: rows[0]
//     });
//   } catch (error) {
//     console.error("Get membership payment status error:", error);
//     return res.status(500).json({ statusCode: 500, message: "Failed to fetch payment status" });
//   }
// };



const crypto = require("crypto");
const pool = require("../db/db");
const razorpay = require("../config/razorpay");

/* =========================================================
   HELPERS
   ========================================================= */

const calculateMembershipAmount = async (planId, subscriptionType) => {
  try {
    const planResult = await pool.query(
      `SELECT id, plan_name, monthly_price, yearly_price, yearly_discount_percentage
         FROM tbl_membership_plans
        WHERE id = $1
          AND status = 'ACTIVE'`,
      [planId]
    );

    if (planResult.rows.length === 0) {
      return { success: false, statusCode: 404, message: "Active membership plan not found" };
    }

    const plan = planResult.rows[0];

    let baseAmount;
    let discountAmount = 0;

    if (subscriptionType === "MONTHLY") {
      baseAmount = Number(plan.monthly_price);
    } else {
      baseAmount = Number(plan.yearly_price);
      const discountPercentage = Number(plan.yearly_discount_percentage) || 0;
      discountAmount = (baseAmount * discountPercentage) / 100;
    }

    if (!Number.isFinite(baseAmount) || baseAmount < 0) {
      return { success: false, statusCode: 500, message: "Invalid membership plan price configuration" };
    }

    discountAmount = Math.round(discountAmount * 100) / 100;

    const taxableAmount = Math.max(baseAmount - discountAmount, 0);
    const taxPercentage = Number(process.env.MEMBERSHIP_TAX_PERCENT || 0);
    const taxAmount = Math.round(taxableAmount * taxPercentage) / 100;
    const payableAmount = Math.round((taxableAmount + taxAmount) * 100) / 100;

    return {
      success: true,
      data: {
        plan_id: plan.id,
        plan_name: plan.plan_name,
        subscription_type: subscriptionType,
        base_amount: baseAmount,
        discount_amount: discountAmount,
        tax_amount: taxAmount,
        payable_amount: payableAmount,
        currency: "INR"
      }
    };
  } catch (error) {
    console.error("Calculate membership amount error:", error);
    return { success: false, statusCode: 500, message: "Failed to calculate membership amount" };
  }
};

// Adds 1 month / 1 year, keeping the day valid (e.g. 31 Jan -> 28/29 Feb)
const addMembershipPeriod = (date, subscriptionType) => {
  const result = new Date(date);
  const originalDay = result.getDate();

  result.setDate(1);

  if (subscriptionType === "MONTHLY") {
    result.setMonth(result.getMonth() + 1);
  } else {
    result.setFullYear(result.getFullYear() + 1);
  }

  const lastDay = new Date(result.getFullYear(), result.getMonth() + 1, 0).getDate();
  result.setDate(Math.min(originalDay, lastDay));

  return result;
};

// Checks a Razorpay HMAC-SHA256 signature
function isValidSignature(data, signature, secret) {
  if (!data || !signature) return false;

  const expected = crypto.createHmac("sha256", secret).update(data).digest("hex");
  const received = String(signature);

  return (
    expected.length === received.length &&
    crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(received))
  );
}

/**
 * Marks the payment SUCCESS and creates the membership.
 * Safe to call twice (verify API and webhook both call it).
 * userId is passed only from the verify API (ownership check).
 */
async function activateMembership(razorpayOrderId, payment, userId = null) {
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const paymentResult = await client.query(
      `SELECT *
         FROM tbl_membership_payments
        WHERE gateway_order_id = $1
        FOR UPDATE`,
      [razorpayOrderId]
    );

    const record = paymentResult.rows[0];

    if (!record) {
      await client.query("ROLLBACK");
      return { code: "NOT_FOUND" };
    }

    if (userId !== null && String(record.user_id) !== String(userId)) {
      await client.query("ROLLBACK");
      return { code: "FORBIDDEN" };
    }

    if (record.payment_status === "SUCCESS") {
      await client.query("COMMIT");
      return { code: "ALREADY_DONE", membershipId: record.membership_id };
    }

    const expectedPaise = Math.round(Number(record.payable_amount) * 100);

    if (Number(payment.amount) !== expectedPaise || payment.currency !== record.currency) {
      await client.query("ROLLBACK");
      return { code: "AMOUNT_MISMATCH" };
    }

    // One membership activation per user at a time
    await client.query(`SELECT pg_advisory_xact_lock($1::bigint)`, [record.user_id]);

    // Renewal: if the same plan is still running, the new period starts after it ends
    const previousResult = await client.query(
      `SELECT id, expiry_date
         FROM tbl_user_memberships
        WHERE user_id = $1
          AND plan_id = $2
          AND status <> 'CANCELLED'
        ORDER BY expiry_date DESC, id DESC
        LIMIT 1`,
      [record.user_id, record.plan_id]
    );

    const previous = previousResult.rows[0] || null;
    const today = new Date();
    const previousExpiry = previous ? new Date(previous.expiry_date) : null;

    const startDate = previousExpiry && previousExpiry > today ? previousExpiry : today;
    const expiryDate = addMembershipPeriod(startDate, record.subscription_type);
    const membershipStatus = startDate > today ? "UPCOMING" : "ACTIVE";

    const membershipResult = await client.query(
      `INSERT INTO tbl_user_memberships (
          user_id, plan_id, subscription_type, amount,
          start_date, expiry_date, status, payment_id, renewed_from_membership_id
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING id`,
      [
        record.user_id,
        record.plan_id,
        record.subscription_type,
        record.payable_amount,
        startDate,
        expiryDate,
        membershipStatus,
        record.payment_id,
        previous?.id || null
      ]
    );

    const membershipId = membershipResult.rows[0].id;

    const transactionId =
      payment.acquirer_data?.upi_transaction_id ||
      payment.acquirer_data?.rrn ||
      payment.acquirer_data?.auth_code ||
      null;

    await client.query(
      `UPDATE tbl_membership_payments
          SET membership_id             = $1,
              gateway_payment_id        = $2,
              gateway_status            = 'captured',
              payment_status            = 'SUCCESS',
              payment_method            = $3,
              transaction_id            = $4,
              gateway_error_code        = NULL,
              gateway_error_description = NULL,
              failure_reason            = NULL,
              paid_at                   = CURRENT_TIMESTAMP,
              updated_at                = CURRENT_TIMESTAMP
        WHERE payment_id = $5`,
      [membershipId, payment.id, payment.method || "RAZORPAY", transactionId, record.payment_id]
    );

    await client.query("COMMIT");

    return {
      code: "ACTIVATED",
      membershipId,
      membershipStatus,
      startDate,
      expiryDate
    };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => { });
    throw error;
  } finally {
    client.release();
  }
}

// Records a failed attempt (never overwrites a SUCCESS)
async function markPaymentFailed(payment) {
  await pool.query(
    `UPDATE tbl_membership_payments
        SET gateway_payment_id        = $2,
            gateway_status            = 'failed',
            payment_status            = 'FAILED',
            payment_method            = $3,
            gateway_error_code        = $4,
            gateway_error_description = $5,
            failure_reason            = $6,
            updated_at                = CURRENT_TIMESTAMP
      WHERE gateway_order_id = $1
        AND payment_status <> 'SUCCESS'`,
    [
      payment.order_id,
      payment.id,
      payment.method || "RAZORPAY",
      payment.error_code || null,
      payment.error_description || null,
      payment.error_reason || null
    ]
  );
}

/* =========================================================
   1. CREATE ORDER — POST /membership-payments/create-order (JWT)
   ========================================================= */

exports.createMembershipOrder = async (req, res) => {
  try {
    const userId = req.user.user_id;
    const { plan_id, subscription_type } = req.body || {};

    const planId = Number(plan_id);
    if (!Number.isInteger(planId) || planId <= 0) {
      return res.status(400).json({ statusCode: 400, message: "Valid membership plan ID is required" });
    }

    const subscriptionType = String(subscription_type || "").trim().toUpperCase();
    if (!["MONTHLY", "YEARLY"].includes(subscriptionType)) {
      return res.status(400).json({ statusCode: 400, message: "Valid subscription type is required" });
    }

    const amountResult = await calculateMembershipAmount(planId, subscriptionType);
    if (!amountResult.success) {
      return res.status(amountResult.statusCode).json({
        statusCode: amountResult.statusCode,
        message: amountResult.message
      });
    }

    const amountData = amountResult.data;
    const payableAmount = Number(amountData.payable_amount);
    const amountInPaise = Math.round(payableAmount * 100);
    const currency = amountData.currency;

    if (!Number.isInteger(amountInPaise) || amountInPaise < 100) {
      return res.status(400).json({ statusCode: 400, message: "Payment amount must be at least ₹1" });
    }

    // Reuse an unpaid Razorpay order for the same plan if the amount hasn't changed
    const pendingResult = await pool.query(
      `SELECT payment_id, gateway_order_id, payable_amount, currency
         FROM tbl_membership_payments
        WHERE user_id = $1
          AND plan_id = $2
          AND subscription_type = $3
          AND payment_gateway = 'RAZORPAY'
          AND payment_status = 'PENDING'
        ORDER BY created_at DESC
        LIMIT 1`,
      [userId, amountData.plan_id, subscriptionType]
    );

    const pending = pendingResult.rows[0];

    if (
      pending?.gateway_order_id &&
      Math.round(Number(pending.payable_amount) * 100) === amountInPaise &&
      pending.currency === currency
    ) {
      const existingOrder = await razorpay.orders.fetch(pending.gateway_order_id);

      if (existingOrder.status === "created") {
        return res.status(200).json({
          statusCode: 200,
          message: "Existing Razorpay order retrieved successfully",
          data: {
            payment_id: pending.payment_id,
            razorpay_order_id: existingOrder.id,
            razorpay_key_id: process.env.RAZORPAY_KEY_ID,
            amount: existingOrder.amount,
            currency: existingOrder.currency,
            membership: amountData
          }
        });
      }

      if (existingOrder.status === "paid") {
        return res.status(409).json({
          statusCode: 409,
          message: "Payment is already completed. Please refresh your membership status."
        });
      }
    }

    const gatewayOrder = await razorpay.orders.create({
      amount: amountInPaise,
      currency,
      receipt: `mem_${userId}_${Date.now()}`,
      notes: {
        user_id: String(userId),
        plan_id: String(planId),
        subscription_type: subscriptionType
      }
    });

    const paymentResult = await pool.query(
      `INSERT INTO tbl_membership_payments (
          user_id, plan_id, subscription_type, amount, base_amount,
          discount_amount, tax_amount, payable_amount, currency,
          payment_gateway, gateway_order_id, gateway_status, payment_status
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'RAZORPAY', $10, 'created', 'PENDING')
       RETURNING payment_id`,
      [
        userId,
        amountData.plan_id,
        subscriptionType,
        payableAmount,
        amountData.base_amount,
        amountData.discount_amount,
        amountData.tax_amount,
        payableAmount,
        currency,
        gatewayOrder.id
      ]
    );

    return res.status(201).json({
      statusCode: 201,
      message: "Razorpay order created successfully",
      data: {
        payment_id: paymentResult.rows[0].payment_id,
        razorpay_order_id: gatewayOrder.id,
        razorpay_key_id: process.env.RAZORPAY_KEY_ID,
        amount: gatewayOrder.amount,
        currency: gatewayOrder.currency,
        membership: amountData
      }
    });
  } catch (error) {
    console.error("Create membership order error:", error);
    return res.status(500).json({ statusCode: 500, message: "Failed to create payment order" });
  }
};

/* =========================================================
   2. VERIFY PAYMENT — POST /membership-payments/verify-payment (JWT)
      Called by frontend after payment success
   ========================================================= */

exports.verifyMembershipPayment = async (req, res) => {
  const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body || {};

  if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
    return res.status(400).json({
      statusCode: 400,
      message: "razorpay_order_id, razorpay_payment_id and razorpay_signature are required"
    });
  }

  try {
    const valid = isValidSignature(
      `${razorpay_order_id}|${razorpay_payment_id}`,
      razorpay_signature,
      process.env.RAZORPAY_KEY_SECRET
    );

    if (!valid) {
      return res.status(400).json({ statusCode: 400, message: "Payment verification failed" });
    }

    // Confirm the real status with Razorpay
    const payment = await razorpay.payments.fetch(razorpay_payment_id);

    if (payment.order_id !== razorpay_order_id) {
      return res.status(400).json({ statusCode: 400, message: "Payment does not belong to this order" });
    }

    if (payment.status === "authorized") {
      return res.status(202).json({
        statusCode: 202,
        message: "Payment received. Your membership will be activated shortly."
      });
    }

    if (payment.status !== "captured") {
      return res.status(400).json({
        statusCode: 400,
        message: `Payment not completed (status: ${payment.status})`
      });
    }

    const result = await activateMembership(razorpay_order_id, payment, req.user.user_id);

    if (result.code === "NOT_FOUND") {
      return res.status(404).json({ statusCode: 404, message: "Membership payment not found" });
    }
    if (result.code === "FORBIDDEN") {
      return res.status(403).json({ statusCode: 403, message: "This payment does not belong to you" });
    }
    if (result.code === "AMOUNT_MISMATCH") {
      return res.status(400).json({ statusCode: 400, message: "Payment amount does not match the plan" });
    }

    return res.status(200).json({
      statusCode: 200,
      message: "Payment verified & membership activated",
      data: {
        membership_id: result.membershipId,
        membership_status: result.membershipStatus,
        start_date: result.startDate,
        expiry_date: result.expiryDate
      }
    });
  } catch (error) {
    console.error("Verify membership payment error:", error);
    return res.status(500).json({ statusCode: 500, message: "Unable to verify payment" });
  }
};

/* =========================================================
   3. WEBHOOK — POST /membership-payments/webhook
      Called by Razorpay, NOT by frontend
   ========================================================= */

exports.razorpayWebhook = async (req, res) => {
  try {
    const valid = isValidSignature(
      JSON.stringify(req.body),
      req.headers["x-razorpay-signature"],
      process.env.RAZORPAY_WEBHOOK_MEMBER_SECRET
    );

    if (!valid) {
      return res.status(400).json({ message: "Invalid webhook signature" });
    }

    const event = req.body;
    const payment = event.payload?.payment?.entity;

    if (event.event === "order.paid" && payment) {
      // Product orders also arrive here; they return NOT_FOUND and are ignored
      const result = await activateMembership(payment.order_id, payment);

      if (result.code === "AMOUNT_MISMATCH") {
        console.error("Membership webhook amount mismatch for order", payment.order_id);
      }
    }

    if (event.event === "payment.failed" && payment) {
      await markPaymentFailed(payment);
    }

    return res.status(200).json({ message: "Webhook processed" });
  } catch (error) {
    console.error("Membership webhook error:", error);

    // Non-200 makes Razorpay retry later
    return res.status(500).json({ message: "Webhook processing failed" });
  }
};

/* =========================================================
   4. PAYMENT STATUS — GET /membership-payments/status/:payment_id (JWT)
   ========================================================= */

exports.getPaymentStatus = async (req, res) => {
  try {
    const paymentId = Number(req.params.payment_id);

    if (!Number.isInteger(paymentId) || paymentId <= 0) {
      return res.status(400).json({ statusCode: 400, message: "Valid payment ID is required" });
    }

    const result = await pool.query(
      `SELECT payment_id, gateway_order_id, gateway_payment_id, plan_id, subscription_type,
              payable_amount, currency, payment_status, membership_id, paid_at
         FROM tbl_membership_payments
        WHERE payment_id = $1
          AND user_id = $2`,
      [paymentId, req.user.user_id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ statusCode: 404, message: "Payment record not found" });
    }

    return res.status(200).json({
      statusCode: 200,
      message: "Payment status retrieved successfully",
      data: result.rows[0]
    });
  } catch (error) {
    console.error("Get payment status error:", error);
    return res.status(500).json({ statusCode: 500, message: "Internal server error" });
  }
};