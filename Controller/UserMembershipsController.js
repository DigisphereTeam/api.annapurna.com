const pool = require("../db/db");

exports.getAllUserMemberships = async (req, res) => {
  try {
    const { status } = req.query;

    const values = [];
    const conditions = [];

    if (status) {
      const membershipStatus = status.toUpperCase();

      if (
        !["ACTIVE", "EXPIRED", "CANCELLED", "EXPIRING_SOON"].includes(
          membershipStatus
        )
      ) {
        return res.status(400).json({
          success: false,
          statusCode: 400,
          message: "Invalid membership status"
        });
      }

      if (membershipStatus === "EXPIRING_SOON") {
        conditions.push(`um.status = 'ACTIVE'`);
        conditions.push(
          `um.expiry_date BETWEEN CURRENT_TIMESTAMP
           AND CURRENT_TIMESTAMP + INTERVAL '7 days'`
        );
      } else {
        values.push(membershipStatus);
        conditions.push(`um.status = $${values.length}`);
      }
    }

    const whereClause = conditions.length
      ? `WHERE ${conditions.join(" AND ")}`
      : "";

    const result = await pool.query(
      `SELECT
          um.id,
          um.user_id,
          u.first_name,
          u.last_name,
          u.phone_number,
          um.plan_id,
          mp.plan_name,
          um.subscription_type,
          um.amount,
          um.start_date,
          um.expiry_date,
          um.status,
          um.created_at
       FROM tbl_user_memberships um
       JOIN tbl_users u
          ON u.user_id = um.user_id
       JOIN tbl_membership_plans mp
          ON mp.id = um.plan_id
       ${whereClause}
       ORDER BY um.expiry_date ASC`,
      values
    );

    return res.status(200).json({
      success: true,
      statusCode: 200,
      message: "User memberships fetched successfully",
      data: result.rows
    });
  } catch (error) {
    console.error("Get All User Memberships Error:", error);

    return res.status(500).json({
      success: false,
      statusCode: 500,
      message: "Internal server error"
    });
  }
};


exports.getMembershipDashboard = async (req, res) => {
  try {
    const subscriptionType = req.query.subscription_type || null;

    if (
      subscriptionType &&
      !["MONTHLY", "YEARLY"].includes(subscriptionType)
    ) {
      return res.status(400).json({
        success: false,
        statusCode: 400,
        message: "Valid subscription type is required"
      });
    }

    const subscriptionCondition = subscriptionType
      ? "AND subscription_type = $1"
      : "";

    const subscriptionConditionUM = subscriptionType
      ? "AND um.subscription_type = $1"
      : "";

    const queryValues = subscriptionType ? [subscriptionType] : [];

    const statsQuery = `
      SELECT
        (
          SELECT COUNT(*)
          FROM tbl_user_memberships
          WHERE status = 'ACTIVE'
            AND expiry_date > CURRENT_TIMESTAMP
            ${subscriptionCondition}
        ) AS active_members,

        (
          SELECT COUNT(*)
          FROM tbl_user_memberships
          WHERE created_at >= DATE_TRUNC('month', CURRENT_TIMESTAMP)
            AND created_at < DATE_TRUNC('month', CURRENT_TIMESTAMP)
              + INTERVAL '1 month'
            ${subscriptionCondition}
        ) AS new_this_month,

        (
          SELECT COUNT(*)
          FROM tbl_user_memberships
          WHERE status = 'ACTIVE'
            AND expiry_date BETWEEN CURRENT_TIMESTAMP
            AND CURRENT_TIMESTAMP + INTERVAL '7 days'
            ${subscriptionCondition}
        ) AS expiring_in_7_days,

        (
          SELECT COALESCE(SUM(amount), 0)
          FROM tbl_user_memberships
          WHERE created_at >= DATE_TRUNC('month', CURRENT_TIMESTAMP)
            AND created_at < DATE_TRUNC('month', CURRENT_TIMESTAMP)
              + INTERVAL '1 month'
            ${subscriptionCondition}
        ) AS membership_revenue
    `;

    const expiringQuery = `
      SELECT
        um.id AS membership_id,
        um.user_id,
        u.first_name,
        u.last_name,
        u.phone_number,
        mp.plan_name,
        um.subscription_type,
        um.expiry_date
      FROM tbl_user_memberships um
      JOIN tbl_users u ON u.user_id = um.user_id
      JOIN tbl_membership_plans mp ON mp.id = um.plan_id
      WHERE um.status = 'ACTIVE'
        AND um.expiry_date BETWEEN CURRENT_TIMESTAMP
        AND CURRENT_TIMESTAMP + INTERVAL '7 days'
        ${subscriptionConditionUM}
      ORDER BY um.expiry_date ASC
      LIMIT 5
    `;

    const recentSignupsQuery = `
      SELECT
        um.id AS membership_id,
        um.user_id,
        CONCAT_WS(' ', u.first_name, u.last_name) AS member_name,
        u.phone_number,
        mp.plan_name,
        um.subscription_type,
        um.start_date,
        um.amount AS paid_amount,
        um.status,
        um.created_at
      FROM tbl_user_memberships um
      JOIN tbl_users u ON u.user_id = um.user_id
      JOIN tbl_membership_plans mp ON mp.id = um.plan_id
      WHERE 1 = 1
        ${subscriptionConditionUM}
      ORDER BY um.created_at DESC
      LIMIT 5
    `;

    const [
      statsResult,
      expiringResult,
      recentSignupsResult
    ] = await Promise.all([
      pool.query(statsQuery, queryValues),
      pool.query(expiringQuery, queryValues),
      pool.query(recentSignupsQuery, queryValues)
    ]);

    return res.status(200).json({
      success: true,
      statusCode: 200,
      message: "Membership dashboard fetched successfully",
      data: {
        subscription_type: subscriptionType || "ALL",
        overview: statsResult.rows[0],
        expiring_soon: expiringResult.rows,
        recent_signups: recentSignupsResult.rows
      }
    });
  } catch (error) {
    console.error("Get Membership Dashboard Error:", error);

    return res.status(500).json({
      success: false,
      statusCode: 500,
      message: "Internal server error"
    });
  }
};

exports.getMembershipMembersByPlan = async (req, res) => {
  try {
    const subscriptionType = req.query.subscription_type || "ALL";

    if (!["MONTHLY", "YEARLY", "ALL"].includes(subscriptionType)) {
      return res.status(400).json({
        success: false,
        statusCode: 400,
        message: "Valid subscription type is required (MONTHLY, YEARLY or ALL)"
      });
    }

    const query = `
      SELECT
        mp.id AS plan_id,
        mp.plan_name,
        COUNT(um.id) AS members_count
      FROM tbl_membership_plans mp
      LEFT JOIN tbl_user_memberships um
        ON um.plan_id = mp.id
        AND um.status = 'ACTIVE'
        AND um.expiry_date > CURRENT_TIMESTAMP
        AND ($1 = 'ALL' OR um.subscription_type = $1)
      WHERE mp.status = 'ACTIVE'
      GROUP BY mp.id, mp.plan_name
      ORDER BY COUNT(um.id) DESC
    `;

    const result = await pool.query(query, [subscriptionType]);

    return res.status(200).json({
      success: true,
      statusCode: 200,
      message: "Membership members by plan fetched successfully",
      data: {
        subscription_type: subscriptionType,
        plans: result.rows
      }
    });
  } catch (error) {
    console.error("Get Membership Members By Plan Error:", error);

    return res.status(500).json({
      success: false,
      statusCode: 500,
      message: "Internal server error"
    });
  }
};

exports.getMemberMembershipDetails = async (req, res) => {
  try {
    const { user_id } = req.params;

    if (!user_id || !/^[1-9]\d*$/.test(user_id)) {
      return res.status(400).json({
        success: false,
        statusCode: 400,
        message: "Valid user ID is required",
      });
    }

    const customerQuery = `
      SELECT
        u.user_id,
        u.first_name,
        u.last_name,
        u.email,
        u.phone_number,
        CONCAT_WS(', ',
          NULLIF(u.street, ''),
          NULLIF(u.city, ''),
          NULLIF(u.state, ''),
          NULLIF(u.pincode, '')
        ) AS address,
        (
          SELECT MIN(um.start_date)
          FROM tbl_user_memberships um
          WHERE um.user_id = u.user_id
        ) AS customer_since
      FROM tbl_users u
      WHERE u.user_id = $1
    `;

    const membershipQuery = `
      SELECT
        um.id AS membership_id,
        um.plan_id,
        mp.plan_name,
        um.subscription_type,
        um.amount AS amount_paid,
        um.start_date,
        um.expiry_date,
        um.status
      FROM tbl_user_memberships um
      LEFT JOIN tbl_membership_plans mp
        ON mp.id = um.plan_id
      WHERE um.user_id = $1
      ORDER BY
        CASE WHEN UPPER(um.status) = 'ACTIVE' THEN 0 ELSE 1 END,
        um.created_at DESC
      LIMIT 1
    `;

    const paymentsQuery = `
          SELECT
            p.payment_id,
            p.membership_id,
            p.plan_id,
            mp.plan_name,
            p.subscription_type,
            p.payable_amount,
            p.currency,
            p.transaction_id,
            p.payment_method,
            p.payment_status,
            p.paid_at,
            p.created_at,
            um.start_date,
            um.expiry_date,
            um.status AS membership_status,
            um.auto_renew,
            um.renewed_from_membership_id
          FROM tbl_membership_payments p
          LEFT JOIN tbl_membership_plans mp
            ON mp.id = p.plan_id
          LEFT JOIN tbl_user_memberships um
            ON um.id = p.membership_id
            AND um.user_id = p.user_id
          WHERE p.user_id = $1
          ORDER BY p.created_at DESC
        `;

    const [customerResult, membershipResult, paymentsResult] =
      await Promise.all([
        pool.query(customerQuery, [user_id]),
        pool.query(membershipQuery, [user_id]),
        pool.query(paymentsQuery, [user_id]),
      ]);

    if (customerResult.rows.length === 0) {
      return res.status(404).json({
        success: false,
        statusCode: 404,
        message: `User with ID ${user_id} not found`,
      });
    }

    const customer = customerResult.rows[0];
    const membership = membershipResult.rows[0] || null;

    const payments = paymentsResult.rows.map((payment) => ({
      payment_id: payment.payment_id,
      membership_id: payment.membership_id,
      paid_at: payment.paid_at,
      plan_name: payment.plan_name,
      subscription_type: payment.subscription_type,
      amount: payment.payable_amount,
      payment_method: payment.payment_method,
      transaction_reference: payment.transaction_id,
      status: payment.payment_status,
      membership_start_date: payment.start_date,
      membership_expiry_date: payment.expiry_date,
      created_at: payment.created_at
    }));

    return res.status(200).json({
      success: true,
      statusCode: 200,
      message: "Membership details fetched successfully",
      data: {
        customer: {
          user_id: customer.user_id,
          name: `${customer.first_name || ""} ${customer.last_name || ""}`.trim(),
          phone: customer.phone_number,
          email: customer.email,
          address: customer.address,
          customer_since: customer.customer_since,
        },
        membership: membership
          ? {
            membership_id: membership.membership_id,
            plan_id: membership.plan_id,
            plan_name: membership.plan_name,
            subscription_type: membership.subscription_type,
            amount_paid: membership.amount_paid,
            start_date: membership.start_date,
            expiry_date: membership.expiry_date,
            status: membership.status
          }
          : null,
        payments
      },
    });
  } catch (error) {
    console.error("Get Member Membership Details Error:", error);

    return res.status(500).json({
      success: false,
      statusCode: 500,
      message: "Internal server error",
    });
  }
};


exports.getMyMembershipDetails = async (req, res) => {
  try {
    const user_id = req.user.user_id;

    const membershipQuery = `
          SELECT
              um.id AS membership_id,
              um.plan_id,
              mp.plan_name,
              um.subscription_type,
              um.amount AS amount_paid,
              um.start_date,
              um.expiry_date,
              um.status,
              um.auto_renew,
              CASE
                  WHEN UPPER(um.subscription_type) = 'YEARLY'
                      THEN mp.yearly_benefits
                  WHEN UPPER(um.subscription_type) = 'MONTHLY'
                      THEN mp.monthly_benefits
                  WHEN UPPER(um.subscription_type) = 'FREE'
                      THEN COALESCE(
                          NULLIF(mp.yearly_benefits, '[]'::jsonb),
                          NULLIF(mp.monthly_benefits, '[]'::jsonb),
                          '[]'::jsonb
                      )
              END AS benefits
          FROM public.tbl_user_memberships um
          LEFT JOIN public.tbl_membership_plans mp
              ON mp.id = um.plan_id
          WHERE um.user_id = $1
              AND UPPER(um.status) = 'ACTIVE'
              AND (
                  um.expiry_date IS NULL
                  OR um.expiry_date >= CURRENT_DATE
              )
          ORDER BY um.created_at DESC
          LIMIT 1
      `;

    const billingQuery = `
      SELECT
        p.payment_id,
        p.membership_id,
        p.plan_id,
        mp.plan_name,
        p.subscription_type,
        p.payable_amount,
        p.currency,
        p.transaction_id,
        p.payment_method,
        p.payment_status,
        p.paid_at,
        p.created_at
      FROM public.tbl_membership_payments p
      LEFT JOIN public.tbl_membership_plans mp
        ON mp.id = p.plan_id
      WHERE p.user_id = $1
          AND UPPER(p.payment_status) = 'SUCCESS'
      ORDER BY p.created_at DESC
    `;

    const [membershipResult, billingResult] = await Promise.all([
      pool.query(membershipQuery, [user_id]),
      pool.query(billingQuery, [user_id])
    ]);

    return res.status(200).json({
      success: true,
      statusCode: 200,
      message: "Membership details fetched successfully",
      data: {
        current_membership: membershipResult.rows[0] || null,
        billing_history: billingResult.rows
      }
    });

  } catch (error) {
    console.error("Get My Membership Details Error:", error);

    return res.status(500).json({
      success: false,
      statusCode: 500,
      message: "Internal server error"
    });
  }
};

exports.getCurrentMembershipPlan = async (req, res) => {
  try {
    const user_id = req.user.user_id;

    const query = `
      SELECT
        um.id AS membership_id,
        um.plan_id,
        mp.plan_name,
        um.subscription_type,
        um.amount AS amount_paid,
        um.start_date,
        um.expiry_date,
        um.status
      FROM public.tbl_user_memberships um
      LEFT JOIN public.tbl_membership_plans mp
        ON mp.id = um.plan_id
      WHERE um.user_id = $1
        AND UPPER(um.status) = 'ACTIVE'
        AND (
          um.expiry_date IS NULL
          OR um.expiry_date >= CURRENT_DATE
        )
      ORDER BY um.created_at DESC
      LIMIT 1
    `;

    const result = await pool.query(query, [user_id]);

    if (result.rows.length === 0) {
      return res.status(200).json({
        success: true,
        statusCode: 200,
        message: "No active membership found",
        data: null
      });
    }

    return res.status(200).json({
      success: true,
      statusCode: 200,
      message: "Current membership plan fetched successfully",
      data: result.rows[0]
    });

  } catch (error) {
    console.error("Get Current Membership Plan Error:", error);

    return res.status(500).json({
      success: false,
      statusCode: 500,
      message: "Internal server error"
    });
  }
};


exports.activateFreePlan = async (req, res) => {
  const user_id = req.user.user_id;

  const client = await pool.connect();
  let transactionStarted = false;

  try {
    const planResult = await client.query(
      `SELECT id, plan_name
             FROM public.tbl_membership_plans
             WHERE monthly_price = 0
               AND yearly_price = 0
               AND status = 'ACTIVE'
             LIMIT 1`
    );

    if (planResult.rows.length === 0) {
      return res.status(404).json({
        statusCode: 404,
        message: "Free membership plan not found"
      });
    }

    const freePlan = planResult.rows[0];

    await client.query("BEGIN");
    transactionStarted = true;

    const existingMembership = await client.query(
      `SELECT id
             FROM public.tbl_user_memberships
             WHERE user_id = $1
               AND status = 'ACTIVE'
             LIMIT 1
             FOR UPDATE`,
      [user_id]
    );

    if (existingMembership.rows.length > 0) {
      await client.query("ROLLBACK");
      transactionStarted = false;

      return res.status(400).json({
        statusCode: 400,
        message: "You already have an active membership"
      });
    }

    const membershipResult = await client.query(
      `INSERT INTO public.tbl_user_memberships
            (
                user_id,
                plan_id,
                subscription_type,
                amount,
                start_date,
                expiry_date,
                status,
                auto_renew
            )
            VALUES ($1, $2, 'FREE', 0, CURRENT_TIMESTAMP, NULL, 'ACTIVE', false)
            RETURNING *`,
      [user_id, freePlan.id]
    );

    await client.query("COMMIT");
    transactionStarted = false;

    return res.status(201).json({
      statusCode: 201,
      message: "Free membership activated successfully",
      membership: membershipResult.rows[0]
    });

  } catch (error) {
    if (transactionStarted) {
      await client.query("ROLLBACK");
    }

    console.error("Free Membership Activation Error:", error);

    return res.status(500).json({
      statusCode: 500,
      message: error.message || "Internal server error"
    });

  } finally {
    client.release();
  }
};



