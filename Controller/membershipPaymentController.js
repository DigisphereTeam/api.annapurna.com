const crypto = require("crypto");
const pool = require("../db/db");
const razorpay = require("../config/razorpay");

const calculateMembershipAmount = async (planId, subscriptionType) => {
  try {
    const planResult = await pool.query(
      `SELECT
          id,
          plan_name,
          monthly_price,
          yearly_price,
          yearly_discount_percentage
       FROM tbl_membership_plans
       WHERE id = $1
         AND status = 'ACTIVE'`,
      [planId]
    );

    if (planResult.rows.length === 0) {
      return {
        success: false,
        statusCode: 404,
        message: "Active membership plan not found"
      };
    }

    const plan = planResult.rows[0];

    let baseAmount;
    let discountAmount = 0;

    if (subscriptionType === "MONTHLY") {
      baseAmount = Number(plan.monthly_price);
    } else if (subscriptionType === "YEARLY") {
      baseAmount = Number(plan.yearly_price);

      const discountPercentage =
        Number(plan.yearly_discount_percentage) || 0;

      discountAmount =
        baseAmount * discountPercentage / 100;
    } else {
      return {
        success: false,
        statusCode: 400,
        message: "Valid subscription type is required"
      };
    }

    if (!Number.isFinite(baseAmount) || baseAmount < 0) {
      return {
        success: false,
        statusCode: 500,
        message: "Invalid membership plan price configuration"
      };
    }

    discountAmount = Math.round(discountAmount * 100) / 100;

    const taxableAmount = Math.max(
      baseAmount - discountAmount,
      0
    );

    const taxPercentage =
      Number(process.env.MEMBERSHIP_TAX_PERCENT || 0);

    const taxAmount =
      Math.round(taxableAmount * taxPercentage) / 100;

    const payableAmount =
      Math.round(
        (taxableAmount + taxAmount) * 100
      ) / 100;

    return {
      success: true,
      statusCode: 200,
      message: "Membership amount calculated successfully",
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

    return {
      success: false,
      statusCode: 500,
      message: "Failed to calculate membership amount"
    };
  }
};

exports.createMembershipOrder = async (req, res) => {
  try {
    const userId = req.user.user_id;
    const { plan_id, subscription_type } = req.body || {};

    const planId = Number(plan_id);

    if (!Number.isInteger(planId) || planId <= 0) {
      return res.status(400).json({
        statusCode: 400,
        message: "Valid membership plan ID is required"
      });
    }

    const subscriptionType = String(subscription_type || "")
      .trim()
      .toUpperCase();

    if (!["MONTHLY", "YEARLY"].includes(subscriptionType)) {
      return res.status(400).json({
        statusCode: 400,
        message: "Valid subscription type is required"
      });
    }

    const amountResult = await calculateMembershipAmount(
      planId,
      subscriptionType
    );

    if (!amountResult.success) {
      return res.status(amountResult.statusCode).json(amountResult);
    }

    const amountData = amountResult.data;

    if (!amountData || amountData.success === false) {
      const statusCode = amountData?.statusCode || 400;

      return res.status(statusCode).json({
        statusCode,
        message: amountData?.message || "Failed to calculate membership amount"
      });
    }

    const payableAmount = Number(amountData.payable_amount);

    if (!Number.isFinite(payableAmount) || payableAmount <= 0) {
      return res.status(400).json({
        statusCode: 400,
        message: "Invalid membership payable amount"
      });
    }

    const amountInPaise = Math.round(payableAmount * 100);

    if (!Number.isInteger(amountInPaise) || amountInPaise < 100) {
      return res.status(400).json({
        statusCode: 400,
        message: "Payment amount must be at least ₹1"
      });
    }

    const currency = amountData.currency || "INR";

    const pendingResult = await pool.query(
      `SELECT
          payment_id,
          gateway_order_id,
          payable_amount,
          currency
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

    if (pendingResult.rows.length > 0) {
      const pendingPayment = pendingResult.rows[0];

      const existingAmount = Math.round(
        Number(pendingPayment.payable_amount) * 100
      );

      if (
        pendingPayment.gateway_order_id &&
        existingAmount === amountInPaise &&
        pendingPayment.currency === currency
      ) {
        const existingOrder = await razorpay.orders.fetch(
          pendingPayment.gateway_order_id
        );

        if (
          existingOrder.status === "created" &&
          existingOrder.amount === amountInPaise &&
          existingOrder.currency === currency
        ) {
          return res.status(200).json({
            statusCode: 200,
            message: "Existing Razorpay order retrieved successfully",
            data: {
              payment_id: pendingPayment.payment_id,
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
    }

    const receipt = `mem_${userId}_${Date.now()}`;

    const gatewayOrder = await razorpay.orders.create({
      amount: amountInPaise,
      currency,
      receipt,
      notes: {
        user_id: String(userId),
        plan_id: String(planId),
        subscription_type: subscriptionType
      }
    });

    const paymentResult = await pool.query(
      `INSERT INTO tbl_membership_payments (
          user_id,
          plan_id,
          subscription_type,
          amount,
          base_amount,
          discount_amount,
          tax_amount,
          payable_amount,
          currency,
          payment_gateway,
          gateway_order_id,
          gateway_status,
          payment_status
       )
       VALUES (
          $1, $2, $3, $4, $5, $6, $7, $8,
          $9, 'RAZORPAY', $10, 'created', 'PENDING'
       )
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
    console.error("Create Razorpay order error:", error);

    return res.status(500).json({
      statusCode: 500,
      message: "Failed to create payment order"
    });
  }
};

exports.verifyPayment = async (req, res) => {
  let client;
  let transactionStarted = false;

  try {
    const userId = req.user.user_id;

    const {
      razorpay_order_id,
      razorpay_payment_id,
      razorpay_signature
    } = req.body || {};

    if (
      !razorpay_order_id ||
      !razorpay_payment_id ||
      !razorpay_signature ||
      typeof razorpay_order_id !== "string" ||
      typeof razorpay_payment_id !== "string" ||
      typeof razorpay_signature !== "string"
    ) {
      return res.status(400).json({
        statusCode: 400,
        message: "Valid Razorpay payment details are required"
      });
    }

    if (!process.env.RAZORPAY_KEY_SECRET) {
      throw new Error("Razorpay key secret is not configured");
    }

    client = await pool.connect();

    await client.query("BEGIN");
    transactionStarted = true;

    const paymentResult = await client.query(
      `SELECT *
       FROM tbl_membership_payments
       WHERE gateway_order_id = $1
         AND user_id = $2
       FOR UPDATE`,
      [razorpay_order_id, userId]
    );

    if (paymentResult.rowCount === 0) {
      await client.query("ROLLBACK");
      transactionStarted = false;

      return res.status(404).json({
        statusCode: 404,
        message: "Payment order not found"
      });
    }

    const payment = paymentResult.rows[0];

    if (payment.payment_status === "SUCCESS") {
      await client.query("COMMIT");
      transactionStarted = false;

      return res.status(200).json({
        statusCode: 200,
        message: "Payment already verified",
        data: {
          payment_id: payment.payment_id,
          membership_id: payment.membership_id,
          payment_status: "SUCCESS"
        }
      });
    }

    if (payment.payment_status !== "PENDING") {
      await client.query("ROLLBACK");
      transactionStarted = false;

      return res.status(400).json({
        statusCode: 400,
        message: "Payment cannot be verified in its current status"
      });
    }

    const expectedSignature = crypto
      .createHmac("sha256", process.env.RAZORPAY_KEY_SECRET)
      .update(`${razorpay_order_id}|${razorpay_payment_id}`)
      .digest("hex");

    const receivedBuffer = Buffer.from(razorpay_signature);
    const expectedBuffer = Buffer.from(expectedSignature);

    if (
      receivedBuffer.length !== expectedBuffer.length ||
      !crypto.timingSafeEqual(receivedBuffer, expectedBuffer)
    ) {
      await client.query("ROLLBACK");
      transactionStarted = false;

      return res.status(400).json({
        statusCode: 400,
        message: "Invalid payment signature"
      });
    }

    const gatewayPayment = await razorpay.payments.fetch(
      razorpay_payment_id
    );

    if (
      gatewayPayment.order_id !== payment.gateway_order_id ||
      gatewayPayment.amount !== Math.round(Number(payment.payable_amount) * 100) ||
      gatewayPayment.currency !== payment.currency
    ) {
      await client.query("ROLLBACK");
      transactionStarted = false;

      return res.status(400).json({
        statusCode: 400,
        message: "Payment details do not match the order"
      });
    }

    if (gatewayPayment.status !== "captured") {
      await client.query("ROLLBACK");
      transactionStarted = false;

      return res.status(400).json({
        statusCode: 400,
        message: "Payment has not been captured"
      });
    }

    const startDate = new Date();
    const expiryDate = new Date(startDate);

    if (payment.subscription_type === "YEARLY") {
      expiryDate.setFullYear(expiryDate.getFullYear() + 1);
    } else if (payment.subscription_type === "MONTHLY") {
      expiryDate.setMonth(expiryDate.getMonth() + 1);
    } else {
      await client.query("ROLLBACK");
      transactionStarted = false;

      return res.status(400).json({
        statusCode: 400,
        message: "Invalid subscription type"
      });
    }

    const membershipResult = await client.query(
      `INSERT INTO tbl_user_memberships (
          user_id,
          plan_id,
          subscription_type,
          amount,
          start_date,
          expiry_date,
          status
       )
       VALUES ($1, $2, $3, $4, $5, $6, 'ACTIVE')
       RETURNING id`,
      [
        userId,
        payment.plan_id,
        payment.subscription_type,
        payment.payable_amount,
        startDate,
        expiryDate
      ]
    );

    const membershipId = membershipResult.rows[0].id;

    await client.query(
      `INSERT INTO tbl_membership_payment_attempts (
          payment_id,
          gateway_payment_id,
          gateway_status,
          amount,
          currency
       )
       VALUES ($1, $2, 'captured', $3, $4)
       ON CONFLICT (gateway_payment_id)
       DO NOTHING`,
      [
        payment.payment_id,
        razorpay_payment_id,
        Number(gatewayPayment.amount) / 100,
        gatewayPayment.currency
      ]
    );

    await client.query(
      `UPDATE tbl_membership_payments
       SET membership_id = $1,
           gateway_payment_id = $2,
           gateway_signature = $3,
           gateway_status = 'captured',
           payment_status = 'SUCCESS',
           gateway_error_code = NULL,
           gateway_error_description = NULL,
           failure_reason = NULL,
           paid_at = CURRENT_TIMESTAMP,
           updated_at = CURRENT_TIMESTAMP
       WHERE payment_id = $4`,
      [
        membershipId,
        razorpay_payment_id,
        razorpay_signature,
        payment.payment_id
      ]
    );

    await client.query("COMMIT");
    transactionStarted = false;

    return res.status(200).json({
      statusCode: 200,
      message: "Payment verified and membership activated successfully",
      data: {
        payment_id: payment.payment_id,
        membership_id: membershipId,
        payment_status: "SUCCESS",
        start_date: startDate,
        expiry_date: expiryDate
      }
    });

  } catch (error) {
    if (client && transactionStarted) {
      await client.query("ROLLBACK").catch(() => { });
    }

    console.error("Verify Razorpay payment error:", error);

    return res.status(500).json({
      statusCode: 500,
      message: "Failed to verify payment"
    });
  } finally {
    if (client) {
      client.release();
    }
  }
};

const addMembershipPeriod = (date, subscriptionType) => {
  const result = new Date(date);
  const originalDay = result.getDate();

  result.setDate(1);

  if (subscriptionType === "MONTHLY") {
    result.setMonth(result.getMonth() + 1);
  } else if (subscriptionType === "YEARLY") {
    result.setFullYear(result.getFullYear() + 1);
  }

  const lastDay = new Date(
    result.getFullYear(),
    result.getMonth() + 1,
    0
  ).getDate();

  result.setDate(Math.min(originalDay, lastDay));

  return result;
};

exports.razorpayWebhook = async (req, res) => {
  let client;

  try {
    const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET;
    const signature = req.headers["x-razorpay-signature"];

    if (
      !webhookSecret ||
      !signature ||
      !Buffer.isBuffer(req.body) ||
      !/^[a-fA-F0-9]{64}$/.test(signature)
    ) {
      return res.status(400).json({
        success: false,
        statusCode: 400,
        message: "Invalid webhook request"
      });
    }

    const expectedSignature = crypto
      .createHmac("sha256", webhookSecret)
      .update(req.body)
      .digest("hex");

    const receivedBuffer = Buffer.from(signature, "hex");
    const expectedBuffer = Buffer.from(expectedSignature, "hex");

    if (
      receivedBuffer.length !== expectedBuffer.length ||
      !crypto.timingSafeEqual(receivedBuffer, expectedBuffer)
    ) {
      return res.status(400).json({
        success: false,
        statusCode: 400,
        message: "Invalid webhook signature"
      });
    }

    const webhookData = JSON.parse(req.body.toString());
    const event = webhookData.event;

    if (!["payment.captured", "payment.failed"].includes(event)) {
      return res.status(200).json({
        success: true,
        statusCode: 200,
        message: "Webhook event ignored"
      });
    }

    const paymentEntity = webhookData.payload?.payment?.entity;

    if (!paymentEntity?.id || !paymentEntity?.order_id) {
      return res.status(400).json({
        success: false,
        statusCode: 400,
        message: "Invalid payment details"
      });
    }

    const {
      id: gatewayPaymentId,
      order_id: gatewayOrderId,
      amount,
      currency,
      method,
      acquirer_data,
      error_code,
      error_description,
      error_reason
    } = paymentEntity;

    const paymentMethod = method || null;

    const transactionId =
      acquirer_data?.upi_transaction_id ||
      acquirer_data?.rrn ||
      acquirer_data?.auth_code ||
      null;

    client = await pool.connect();

    await client.query("BEGIN");

    const paymentResult = await client.query(
      `SELECT *
       FROM tbl_membership_payments
       WHERE gateway_order_id = $1
       FOR UPDATE`,
      [gatewayOrderId]
    );

    if (paymentResult.rowCount === 0) {
      await client.query("ROLLBACK");

      return res.status(200).json({
        success: true,
        statusCode: 200,
        message: "Payment order not found. Webhook ignored"
      });
    }

    const payment = paymentResult.rows[0];

    const expectedAmount = Math.round(
      Number(payment.payable_amount) * 100
    );

    if (
      Number(amount) !== expectedAmount ||
      currency !== payment.currency
    ) {
      await client.query("ROLLBACK");

      return res.status(200).json({
        success: true,
        statusCode: 200,
        message: "Payment amount or currency mismatch"
      });
    }

    const attemptStatus =
      event === "payment.captured" ? "captured" : "failed";

    await client.query(
      `INSERT INTO tbl_membership_payment_attempts (
         payment_id,
         gateway_payment_id,
         gateway_status,
         amount,
         currency,
         error_code,
         error_description,
         error_reason
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT (gateway_payment_id)
       DO UPDATE SET
         gateway_status = EXCLUDED.gateway_status,
         error_code = EXCLUDED.error_code,
         error_description = EXCLUDED.error_description,
         error_reason = EXCLUDED.error_reason,
         updated_at = CURRENT_TIMESTAMP`,
      [
        payment.payment_id,
        gatewayPaymentId,
        attemptStatus,
        Number(amount) / 100,
        currency,
        error_code || null,
        error_description || null,
        error_reason || null
      ]
    );

    if (event === "payment.failed") {
      if (payment.payment_status !== "SUCCESS") {
        await client.query(
          `UPDATE tbl_membership_payments
           SET gateway_payment_id = $1,
               gateway_status = 'failed',
               payment_status = 'FAILED',
               payment_method = $2,
               transaction_id = $3,
               gateway_error_code = $4,
               gateway_error_description = $5,
               failure_reason = $6,
               updated_at = CURRENT_TIMESTAMP
           WHERE payment_id = $7`,
          [
            gatewayPaymentId,
            paymentMethod,
            transactionId,
            error_code || null,
            error_description || null,
            error_reason || null,
            payment.payment_id
          ]
        );
      }

      await client.query("COMMIT");

      return res.status(200).json({
        success: true,
        statusCode: 200,
        message: "Failed payment attempt recorded"
      });
    }

    if (payment.payment_status === "SUCCESS") {
      await client.query("COMMIT");

      return res.status(200).json({
        success: true,
        statusCode: 200,
        message: "Payment already processed"
      });
    }

    if (!["MONTHLY", "YEARLY"].includes(payment.subscription_type)) {
      await client.query("ROLLBACK");

      return res.status(200).json({
        success: true,
        statusCode: 200,
        message: "Invalid subscription type"
      });
    }

    await client.query(
      `SELECT pg_advisory_xact_lock($1::bigint)`,
      [payment.user_id]
    );

    const previousMembershipResult = await client.query(
      `SELECT *
       FROM tbl_user_memberships
       WHERE user_id = $1
         AND plan_id = $2
         AND status <> 'CANCELLED'
       ORDER BY expiry_date DESC, id DESC
       LIMIT 1
       FOR UPDATE`,
      [payment.user_id, payment.plan_id]
    );

    const previousMembership =
      previousMembershipResult.rows[0] || null;

    const today = new Date();

    const previousExpiryDate = previousMembership
      ? new Date(previousMembership.expiry_date)
      : null;

    const newStartDate =
      previousExpiryDate && previousExpiryDate > today
        ? previousExpiryDate
        : today;

    const newExpiryDate = addMembershipPeriod(
      newStartDate,
      payment.subscription_type
    );

    const membershipStatus =
      newStartDate > today ? "UPCOMING" : "ACTIVE";

    const membershipResult = await client.query(
      `INSERT INTO tbl_user_memberships (
         user_id,
         plan_id,
         subscription_type,
         amount,
         start_date,
         expiry_date,
         status,
         payment_id,
         renewed_from_membership_id
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING id`,
      [
        payment.user_id,
        payment.plan_id,
        payment.subscription_type,
        payment.payable_amount,
        newStartDate,
        newExpiryDate,
        membershipStatus,
        payment.payment_id,
        previousMembership?.id || null
      ]
    );

    const membershipId = membershipResult.rows[0].id;

    await client.query(
      `UPDATE tbl_membership_payments
       SET membership_id = $1,
           gateway_payment_id = $2,
           gateway_status = 'captured',
           payment_status = 'SUCCESS',
           payment_method = $3,
           transaction_id = $4,
           gateway_error_code = NULL,
           gateway_error_description = NULL,
           failure_reason = NULL,
           paid_at = CURRENT_TIMESTAMP,
           updated_at = CURRENT_TIMESTAMP
       WHERE payment_id = $5`,
      [
        membershipId,
        gatewayPaymentId,
        paymentMethod,
        transactionId,
        payment.payment_id
      ]
    );

    await client.query("COMMIT");

    return res.status(200).json({
      success: true,
      statusCode: 200,
      message: "Payment captured and membership activated successfully",
      data: {
        membership_id: membershipId,
        renewed_from_membership_id: previousMembership?.id || null,
        membership_status: membershipStatus,
        start_date: newStartDate,
        expiry_date: newExpiryDate
      }
    });
  } catch (error) {
    if (client) {
      await client.query("ROLLBACK").catch(() => { });
    }

    console.error("Razorpay webhook error:", error);

    return res.status(500).json({
      success: false,
      statusCode: 500,
      message: "Unable to process Razorpay webhook"
    });
  } finally {
    if (client) {
      client.release();
    }
  }
};

exports.getPaymentStatus = async (req, res) => {
  try {
    const userId = req.user.user_id;
    const paymentId = Number(req.params.payment_id);

    if (!Number.isInteger(paymentId) || paymentId <= 0) {
      return res.status(400).json({
        statusCode: 400,
        message: "Valid payment ID is required"
      });
    }

    const result = await pool.query(
      `
        SELECT
          payment_id,
          gateway_order_id,
          gateway_payment_id,
          plan_id,
          subscription_type,
          payable_amount,
          currency,
          payment_status,
          membership_id,
          paid_at
        FROM tbl_membership_payments
        WHERE payment_id = $1
          AND user_id = $2
      `,
      [paymentId, userId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({
        statusCode: 404,
        message: "Payment record not found"
      });
    }

    return res.status(200).json({
      statusCode: 200,
      message: "Payment status retrieved successfully",
      data: result.rows[0]
    });

  } catch (error) {
    console.error("Get Payment Status Error:", error);

    return res.status(500).json({
      statusCode: 500,
      message: "Internal server error"
    });
  }
};
