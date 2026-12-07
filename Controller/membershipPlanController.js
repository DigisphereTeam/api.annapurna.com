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

    // Validate required fields
    if (
      !plan_name?.trim() ||
      !plan_description?.trim() ||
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

    // Validate prices
    if (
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

    // Combine monthly and yearly benefits
    const allBenefits = [
      ...monthly_benefits,
      ...yearly_benefits
    ];

    // Validate benefit objects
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

      // Validate benefit description
      if (
        !benefit.benefit_description ||
        typeof benefit.benefit_description !== "string" ||
        !benefit.benefit_description.trim()
      ) {
        return res.status(400).json({
          success: false,
          statusCode: 400,
          message: "Benefit description is required"
        });
      }

      // Validate predefined benefit type
      if (
        benefit.benefit_type_id !== null &&
        benefit.benefit_type_id !== undefined
      ) {
        if (
          !Number.isInteger(Number(benefit.benefit_type_id)) ||
          Number(benefit.benefit_type_id) <= 0 ||
          typeof benefit.benefit_value !== "string" ||
          !benefit.benefit_value.trim()
        ) {
          return res.status(400).json({
            success: false,
            statusCode: 400,
            message: "Valid benefit type ID and benefit value are required"
          });
        }
      } else {
        // Validate custom benefit
        if (
          typeof benefit.benefit_name !== "string" ||
          !benefit.benefit_name.trim()
        ) {
          return res.status(400).json({
            success: false,
            statusCode: 400,
            message: "Benefit name is required when benefit type ID is not provided"
          });
        }

        if (
          typeof benefit.benefit_value !== "string" ||
          !benefit.benefit_value.trim()
        ) {
          return res.status(400).json({
            success: false,
            statusCode: 400,
            message: "Benefit value is required"
          });
        }
      }
    }

    // Get unique benefit type IDs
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

    // Check whether benefit type IDs exist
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

    // Calculate yearly savings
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

    // Insert membership plan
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
        button_text?.trim() || null,
        badge_text?.trim() || null,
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

    // Check whether membership plan exists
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

    // Validate prices
    if (
      (monthly_price !== undefined &&
        (!Number.isFinite(Number(monthly_price)) ||
          Number(monthly_price) < 0)) ||
      (yearly_price !== undefined &&
        (!Number.isFinite(Number(yearly_price)) ||
          Number(yearly_price) < 0))
    ) {
      return res.status(400).json({
        success: false,
        statusCode: 400,
        message: "Valid monthly and yearly prices are required"
      });
    }

    // Get updated or existing prices
    const monthlyPrice =
      monthly_price !== undefined
        ? Number(monthly_price)
        : Number(plan.monthly_price);

    const yearlyPrice =
      yearly_price !== undefined
        ? Number(yearly_price)
        : Number(plan.yearly_price);

    // Validate benefits only when provided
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

    // Combine benefits being updated
    const allBenefits = [
      ...(monthly_benefits || []),
      ...(yearly_benefits || [])
    ];

    // Validate benefit objects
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

      // Benefit description is required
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

      // Predefined benefit
      if (
        benefit.benefit_type_id !== null &&
        benefit.benefit_type_id !== undefined
      ) {
        if (
          !Number.isInteger(Number(benefit.benefit_type_id)) ||
          Number(benefit.benefit_type_id) <= 0 ||
          typeof benefit.benefit_value !== "string" ||
          !benefit.benefit_value.trim()
        ) {
          return res.status(400).json({
            success: false,
            statusCode: 400,
            message: "Valid benefit type ID and benefit value are required"
          });
        }
      } else {
        // Custom benefit
        if (
          typeof benefit.benefit_name !== "string" ||
          !benefit.benefit_name.trim()
        ) {
          return res.status(400).json({
            success: false,
            statusCode: 400,
            message: "Benefit name is required when benefit type ID is not provided"
          });
        }
      }
    }

    // Get unique benefit type IDs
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

    // Validate benefit type IDs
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

    // Calculate yearly savings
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

    // Update membership plan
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
        plan_name,
        plan_description,
        monthly_price !== undefined ? monthlyPrice : null,
        yearly_price !== undefined ? yearlyPrice : null,
        monthly_benefits !== undefined
          ? JSON.stringify(monthly_benefits)
          : null,
        yearly_benefits !== undefined
          ? JSON.stringify(yearly_benefits)
          : null,
        button_text,
        badge_text,
        status,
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