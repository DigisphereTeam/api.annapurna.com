const pool = require("../db/db");

exports.createMembershipPlan = async (req, res) => {
  try {
    const {
      plan_name,
      plan_description,
      monthly_price,
      yearly_price,
      monthly_benefits,
      yearly_benefits,
      button_text,
      badge_text,
      status
    } = req.body;

    if (
      typeof plan_name !== "string" ||
      !plan_name.trim() ||
      typeof plan_description !== "string" ||
      !plan_description.trim() ||
      monthly_price === undefined ||
      yearly_price === undefined ||
      !Array.isArray(monthly_benefits) ||
      !Array.isArray(yearly_benefits)
    ) {
      return res.status(400).json({
        success: false,
        statusCode: 400,
        message: "All required membership plan fields are required"
      });
    }

    if (
      monthly_price === null ||
      yearly_price === null ||
      !Number.isFinite(Number(monthly_price)) ||
      !Number.isFinite(Number(yearly_price)) ||
      Number(monthly_price) < 0 ||
      Number(yearly_price) < 0
    ) {
      return res.status(400).json({
        success: false,
        statusCode: 400,
        message: "Valid monthly and yearly prices are required"
      });
    }

    const allBenefits = [
      ...monthly_benefits,
      ...yearly_benefits
    ];

    const allowedBenefitKeys = [
      "benefit_type_id",
      "benefit_description",
      "benefit_value"
    ];

    for (const benefit of allBenefits) {
      if (
        !benefit ||
        typeof benefit !== "object" ||
        Array.isArray(benefit)
      ) {
        return res.status(400).json({
          success: false,
          statusCode: 400,
          message: "Invalid benefit format"
        });
      }

      const invalidKeys = Object.keys(benefit).filter(
        key => !allowedBenefitKeys.includes(key)
      );

      if (invalidKeys.length > 0) {
        return res.status(400).json({
          success: false,
          statusCode: 400,
          message: "Only benefit_type_id, benefit_description and benefit_value are allowed"
        });
      }

      if (
        typeof benefit.benefit_description !== "string" ||
        !benefit.benefit_description.trim()
      ) {
        return res.status(400).json({
          success: false,
          statusCode: 400,
          message: "Benefit description is required"
        });
      }

      if (
        benefit.benefit_type_id !== null &&
        benefit.benefit_type_id !== undefined
      ) {
        if (
          !Number.isInteger(Number(benefit.benefit_type_id)) ||
          Number(benefit.benefit_type_id) <= 0
        ) {
          return res.status(400).json({
            success: false,
            statusCode: 400,
            message: "Valid benefit type ID is required"
          });
        }
      }

      if (
        benefit.benefit_value !== null &&
        benefit.benefit_value !== undefined &&
        (
          typeof benefit.benefit_value !== "string" ||
          !benefit.benefit_value.trim()
        )
      ) {
        return res.status(400).json({
          success: false,
          statusCode: 400,
          message: "Benefit value must be a non-empty string or null"
        });
      }
    }

    const benefitTypeIds = [
      ...new Set(
        allBenefits
          .filter(
            benefit =>
              benefit.benefit_type_id !== null &&
              benefit.benefit_type_id !== undefined
          )
          .map(benefit => Number(benefit.benefit_type_id))
      )
    ];

    if (benefitTypeIds.length > 0) {
      const benefitTypes = await pool.query(
        `
          SELECT id
          FROM tbl_membership_benefit_types
          WHERE id = ANY($1::int[])
        `,
        [benefitTypeIds]
      );

      if (benefitTypes.rows.length !== benefitTypeIds.length) {
        return res.status(400).json({
          success: false,
          statusCode: 400,
          message: "One or more invalid benefit type IDs provided"
        });
      }
    }

    const monthlyPrice = Number(monthly_price);
    const yearlyPrice = Number(yearly_price);

    const annualMonthlyPrice = monthlyPrice * 12;

    const yearlySavings = Math.max(
      annualMonthlyPrice - yearlyPrice,
      0
    );

    const yearlyDiscountPercentage =
      annualMonthlyPrice > 0 && yearlyPrice < annualMonthlyPrice
        ? Number(
          ((yearlySavings / annualMonthlyPrice) * 100).toFixed(2)
        )
        : 0;

    const result = await pool.query(
      `
        INSERT INTO tbl_membership_plans (
          plan_name,
          plan_description,
          monthly_price,
          yearly_price,
          monthly_benefits,
          yearly_benefits,
          button_text,
          badge_text,
          status,
          yearly_savings,
          yearly_discount_percentage
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
        RETURNING *
      `,
      [
        plan_name.trim(),
        plan_description.trim(),
        monthlyPrice,
        yearlyPrice,
        JSON.stringify(monthly_benefits),
        JSON.stringify(yearly_benefits),
        typeof button_text === "string" ? button_text.trim() || null : null,
        typeof badge_text === "string" ? badge_text.trim() || null : null,
        status || "ACTIVE",
        yearlySavings,
        yearlyDiscountPercentage
      ]
    );

    return res.status(201).json({
      success: true,
      statusCode: 201,
      message: "Membership plan created successfully",
      data: result.rows[0]
    });

  } catch (error) {
    console.error("Create Membership Plan Error:", error);

    if (error.code === "23505") {
      return res.status(409).json({
        success: false,
        statusCode: 409,
        message: "Membership plan already exists"
      });
    }

    return res.status(500).json({
      success: false,
      statusCode: 500,
      message: "Internal server error"
    });
  }
};


exports.getMembershipPlans = async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT *
      FROM tbl_membership_plans
      ORDER BY created_at DESC`
    );

    return res.status(200).json({
      success: true,
      statusCode: 200,
      message: "Membership plans fetched successfully",
      data: result.rows
    });
  } catch (error) {
    console.error("Get Membership Plans Error:", error);

    return res.status(500).json({
      success: false,
      statusCode: 500,
      message: "Internal server error"
    });
  }
};

exports.getMembershipPlanById = async (req, res) => {
  try {
    const { id } = req.params;

    if (!/^[1-9]\d*$/.test(id)) {
      return res.status(400).json({
        success: false,
        statusCode: 400,
        message: "Valid membership plan ID is required"
      });
    }

    const result = await pool.query(
      `SELECT *
      FROM tbl_membership_plans
      WHERE id = $1`,
      [id]
    );

    if (!result.rows.length) {
      return res.status(404).json({
        success: false,
        statusCode: 404,
        message: `Membership plan with ID ${id} not found`
      });
    }

    return res.status(200).json({
      success: true,
      statusCode: 200,
      message: "Membership plan fetched successfully",
      data: result.rows[0]
    });
  } catch (error) {
    console.error("Get Membership Plan By ID Error:", error);

    return res.status(500).json({
      success: false,
      statusCode: 500,
      message: "Internal server error"
    });
  }
};

exports.updateMembershipPlan = async (req, res) => {
  try {
    const { id } = req.params;

    const {
      plan_name,
      plan_description,
      monthly_price,
      yearly_price,
      monthly_benefits,
      yearly_benefits,
      button_text,
      badge_text,
      status
    } = req.body;

    if (!Number.isInteger(Number(id)) || Number(id) <= 0) {
      return res.status(400).json({
        success: false,
        statusCode: 400,
        message: "Valid membership plan ID is required"
      });
    }

    const existingPlan = await pool.query(
      `SELECT * FROM tbl_membership_plans WHERE id = $1`,
      [id]
    );

    if (existingPlan.rows.length === 0) {
      return res.status(404).json({
        success: false,
        statusCode: 404,
        message: `Membership plan with ID ${id} not found`
      });
    }

    const plan = existingPlan.rows[0];

    if (
      (plan_name !== undefined &&
        (typeof plan_name !== "string" || !plan_name.trim())) ||
      (plan_description !== undefined &&
        (typeof plan_description !== "string" || !plan_description.trim()))
    ) {
      return res.status(400).json({
        success: false,
        statusCode: 400,
        message: "Valid plan name and description are required"
      });
    }

    if (
      (monthly_price !== undefined &&
        (monthly_price === null ||
          !Number.isFinite(Number(monthly_price)) ||
          Number(monthly_price) < 0)) ||
      (yearly_price !== undefined &&
        (yearly_price === null ||
          !Number.isFinite(Number(yearly_price)) ||
          Number(yearly_price) < 0))
    ) {
      return res.status(400).json({
        success: false,
        statusCode: 400,
        message: "Valid monthly and yearly prices are required"
      });
    }

    if (
      monthly_benefits !== undefined &&
      !Array.isArray(monthly_benefits)
    ) {
      return res.status(400).json({
        success: false,
        statusCode: 400,
        message: "Monthly benefits must be an array"
      });
    }

    if (
      yearly_benefits !== undefined &&
      !Array.isArray(yearly_benefits)
    ) {
      return res.status(400).json({
        success: false,
        statusCode: 400,
        message: "Yearly benefits must be an array"
      });
    }

    const allBenefits = [
      ...(monthly_benefits || []),
      ...(yearly_benefits || [])
    ];

    const allowedBenefitKeys = [
      "benefit_type_id",
      "benefit_description",
      "benefit_value"
    ];

    for (const benefit of allBenefits) {
      if (
        !benefit ||
        typeof benefit !== "object" ||
        Array.isArray(benefit)
      ) {
        return res.status(400).json({
          success: false,
          statusCode: 400,
          message: "Invalid benefit format"
        });
      }

      const invalidKeys = Object.keys(benefit).filter(
        key => !allowedBenefitKeys.includes(key)
      );

      if (invalidKeys.length > 0) {
        return res.status(400).json({
          success: false,
          statusCode: 400,
          message: "Only benefit_type_id, benefit_description and benefit_value are allowed"
        });
      }

      if (
        typeof benefit.benefit_description !== "string" ||
        !benefit.benefit_description.trim()
      ) {
        return res.status(400).json({
          success: false,
          statusCode: 400,
          message: "Benefit description is required"
        });
      }

      if (
        benefit.benefit_type_id !== null &&
        benefit.benefit_type_id !== undefined
      ) {
        if (
          !Number.isInteger(Number(benefit.benefit_type_id)) ||
          Number(benefit.benefit_type_id) <= 0
        ) {
          return res.status(400).json({
            success: false,
            statusCode: 400,
            message: "Valid benefit type ID is required"
          });
        }
      }

      if (
        benefit.benefit_value !== null &&
        benefit.benefit_value !== undefined &&
        (
          typeof benefit.benefit_value !== "string" ||
          !benefit.benefit_value.trim()
        )
      ) {
        return res.status(400).json({
          success: false,
          statusCode: 400,
          message: "Benefit value must be a non-empty string or null"
        });
      }
    }

    const benefitTypeIds = [
      ...new Set(
        allBenefits
          .filter(
            benefit =>
              benefit.benefit_type_id !== null &&
              benefit.benefit_type_id !== undefined
          )
          .map(benefit => Number(benefit.benefit_type_id))
      )
    ];

    if (benefitTypeIds.length > 0) {
      const benefitTypes = await pool.query(
        `
          SELECT id
          FROM tbl_membership_benefit_types
          WHERE id = ANY($1::int[])
        `,
        [benefitTypeIds]
      );

      if (benefitTypes.rows.length !== benefitTypeIds.length) {
        return res.status(400).json({
          success: false,
          statusCode: 400,
          message: "One or more invalid benefit type IDs provided"
        });
      }
    }

    const monthlyPrice =
      monthly_price !== undefined
        ? Number(monthly_price)
        : Number(plan.monthly_price);

    const yearlyPrice =
      yearly_price !== undefined
        ? Number(yearly_price)
        : Number(plan.yearly_price);

    const annualMonthlyPrice = monthlyPrice * 12;

    const yearlySavings = Math.max(
      annualMonthlyPrice - yearlyPrice,
      0
    );

    const yearlyDiscountPercentage =
      annualMonthlyPrice > 0 && yearlyPrice < annualMonthlyPrice
        ? Number(
          ((yearlySavings / annualMonthlyPrice) * 100).toFixed(2)
        )
        : 0;

    const result = await pool.query(
      `
        UPDATE tbl_membership_plans
        SET
          plan_name = COALESCE($1, plan_name),
          plan_description = COALESCE($2, plan_description),
          monthly_price = COALESCE($3, monthly_price),
          yearly_price = COALESCE($4, yearly_price),
          monthly_benefits = COALESCE($5, monthly_benefits),
          yearly_benefits = COALESCE($6, yearly_benefits),
          button_text = COALESCE($7, button_text),
          badge_text = COALESCE($8, badge_text),
          status = COALESCE($9, status),
          yearly_savings = $10,
          yearly_discount_percentage = $11,
          updated_at = CURRENT_TIMESTAMP
        WHERE id = $12
        RETURNING *
      `,
      [
        plan_name !== undefined ? plan_name.trim() : null,
        plan_description !== undefined ? plan_description.trim() : null,
        monthly_price !== undefined ? monthlyPrice : null,
        yearly_price !== undefined ? yearlyPrice : null,
        monthly_benefits !== undefined
          ? JSON.stringify(monthly_benefits)
          : null,
        yearly_benefits !== undefined
          ? JSON.stringify(yearly_benefits)
          : null,
        button_text !== undefined
          ? (typeof button_text === "string" ? button_text.trim() : null)
          : null,
        badge_text !== undefined
          ? (typeof badge_text === "string" ? badge_text.trim() : null)
          : null,
        status !== undefined ? status : null,
        yearlySavings,
        yearlyDiscountPercentage,
        id
      ]
    );

    return res.status(200).json({
      success: true,
      statusCode: 200,
      message: "Membership plan updated successfully",
      data: result.rows[0]
    });

  } catch (error) {
    console.error("Update Membership Plan Error:", error);

    if (error.code === "23505") {
      return res.status(409).json({
        success: false,
        statusCode: 409,
        message: "Membership plan name already exists"
      });
    }

    return res.status(500).json({
      success: false,
      statusCode: 500,
      message: "Internal server error"
    });
  }
};


exports.getMembershipBenefitTypes = async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT
          id,
          benefit_code,
          benefit_name,
          description,
          status,
          created_at,
          updated_at
       FROM tbl_membership_benefit_types
       ORDER BY id ASC`
    );

    return res.status(200).json({
      success: true,
      statusCode: 200,
      message: "Membership benefit types fetched successfully",
      data: result.rows
    });
  } catch (error) {
    console.error("Get Membership Benefit Types Error:", error);

    return res.status(500).json({
      success: false,
      statusCode: 500,
      message: "Internal server error"
    });
  }
};

exports.addMembershipBenefitType = async (req, res) => {
  try {
    const { benefit_code, benefit_name, description } = req.body || {};

    if (!benefit_code || !benefit_name) {
      return res.status(400).json({
        success: false,
        statusCode: 400,
        message: "Benefit code and benefit name are required"
      });
    }

    const result = await pool.query(
      `INSERT INTO tbl_membership_benefit_types
          (benefit_code, benefit_name, description)
       VALUES ($1, $2, $3)
       RETURNING
          id,
          benefit_code,
          benefit_name,
          description,
          status,
          created_at,
          updated_at`,
      [benefit_code, benefit_name, description || null]
    );

    return res.status(201).json({
      success: true,
      statusCode: 201,
      message: "Membership benefit type added successfully",
      data: result.rows[0]
    });
  } catch (error) {
    console.error("Add Membership Benefit Type Error:", error);

    if (error.code === "23505") {
      return res.status(409).json({
        success: false,
        statusCode: 409,
        message: "Benefit code already exists"
      });
    }

    return res.status(500).json({
      success: false,
      statusCode: 500,
      message: "Internal server error"
    });
  }
};

exports.getUserBillingHistory = async (req, res) => {
  try {
    const userId = req.user.user_id;

    const result = await pool.query(
      `SELECT
          p.payment_id,
          p.plan_id,
          mp.plan_name,
          p.subscription_type,
          p.base_amount,
          p.discount_amount,
          p.tax_amount,
          p.payable_amount,
          p.currency,
          p.payment_method,
          p.gateway_order_id,
          p.gateway_payment_id,
          p.gateway_status,
          p.payment_status,
          p.created_at
       FROM tbl_membership_payments p
       LEFT JOIN tbl_membership_plans mp
          ON mp.id = p.plan_id
       WHERE p.user_id = $1
       ORDER BY p.created_at DESC`,
      [userId]
    );

    return res.status(200).json({
      success: true,
      statusCode: 200,
      message: "Billing history retrieved successfully",
      data: result.rows
    });

  } catch (error) {
    console.error("Get user billing history error:", error);

    return res.status(500).json({
      success: false,
      statusCode: 500,
      message: "Failed to retrieve billing history"
    });
  }
};