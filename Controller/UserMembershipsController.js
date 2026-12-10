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
    const subscriptionType = req.query.subscription_type || "MONTHLY";

    if (!["MONTHLY", "YEARLY"].includes(subscriptionType)) {
      return res.status(400).json({
        success: false,
        statusCode: 400,
        message: "Valid subscription type is required (MONTHLY or YEARLY)"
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
        AND um.subscription_type = $1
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

    const membershipsQuery = `
      SELECT
        um.id AS membership_id,
        um.plan_id,
        mp.plan_name,
        um.subscription_type,
        um.amount AS amount_paid,
        um.start_date,
        um.expiry_date,
        um.status,
        CASE
          WHEN UPPER(um.subscription_type) = 'YEARLY'
            THEN mp.yearly_benefits
          ELSE mp.monthly_benefits
        END AS benefits,
        um.created_at
      FROM tbl_user_memberships um
      LEFT JOIN tbl_membership_plans mp
        ON mp.id = um.plan_id
      WHERE um.user_id = $1
      ORDER BY
        CASE
          WHEN UPPER(um.status) = 'ACTIVE'
            AND um.expiry_date >= CURRENT_DATE THEN 0
          ELSE 1
        END,
        um.created_at DESC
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
          um.auto_renew
        FROM tbl_membership_payments p
        LEFT JOIN tbl_membership_plans mp
          ON mp.id = p.plan_id
        LEFT JOIN tbl_user_memberships um
          ON um.id = p.membership_id
          AND um.user_id = p.user_id
        WHERE p.user_id = $1
        ORDER BY p.created_at DESC
      `;

    const [membershipResult, paymentsResult] = await Promise.all([
      pool.query(membershipsQuery, [user_id]),
      pool.query(paymentsQuery, [user_id])
    ]);

    const memberships = membershipResult.rows;

    const currentMembership = memberships.find(
      (membership) =>
        membership.status?.toUpperCase() === "ACTIVE" &&
        new Date(membership.expiry_date) >= new Date(new Date().toDateString())
    ) || null;

    const membershipHistory = memberships
      .filter(
        (membership) =>
          membership.membership_id !== currentMembership?.membership_id
      )
      .map((membership) => ({
        membership_id: membership.membership_id,
        plan_id: membership.plan_id,
        plan_name: membership.plan_name,
        subscription_type: membership.subscription_type,
        amount_paid: membership.amount_paid,
        start_date: membership.start_date,
        expiry_date: membership.expiry_date,
        status: membership.status
      }));

    const payments = paymentsResult.rows.map((payment) => ({
      payment_id: payment.payment_id,
      membership_id: payment.membership_id,
      plan_id: payment.plan_id,
      plan_name: payment.plan_name,
      subscription_type: payment.subscription_type,
      amount: payment.payable_amount,
      currency: payment.currency,
      payment_method: payment.payment_method,
      transaction_reference: payment.transaction_id,
      payment_status: payment.payment_status,
      membership_start_date: payment.start_date,
      membership_expiry_date: payment.expiry_date,
      membership_status: payment.membership_status,
      auto_renew: payment.auto_renew,
      paid_at: payment.paid_at,
      created_at: payment.created_at
    }));

    return res.status(200).json({
      success: true,
      statusCode: 200,
      message: "Membership details fetched successfully",
      data: {
        current_membership: currentMembership
          ? {
            membership_id: currentMembership.membership_id,
            plan_id: currentMembership.plan_id,
            plan_name: currentMembership.plan_name,
            subscription_type: currentMembership.subscription_type,
            amount_paid: currentMembership.amount_paid,
            start_date: currentMembership.start_date,
            expiry_date: currentMembership.expiry_date,
            status: currentMembership.status,
            benefits: currentMembership.benefits || []
          }
          : null,
        membership_history: membershipHistory,
        payment_history: payments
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


