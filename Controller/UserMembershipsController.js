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





