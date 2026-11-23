const pool = require("../db/db");

const isValidId = (id) =>
  /^\d+$/.test(String(id)) && Number(id) > 0;

const addressFields = `
    address_id,
    user_id,
    first_name,
    last_name,
    address,
    city,
    state,
    pincode,
    phone_number,
    address_type,
    is_default,
    created_at,
    updated_at
`;

const validateAddress = (body) => {
  const {
    first_name,
    address,
    city,
    state,
    pincode,
    phone_number,
    address_type = "HOME",
    is_default
  } = body;

  if (
    typeof first_name !== "string" || !first_name.trim() ||
    typeof address !== "string" || !address.trim() ||
    typeof city !== "string" || !city.trim() ||
    typeof state !== "string" || !state.trim() ||
    typeof pincode !== "string" || !/^\d{6}$/.test(pincode.trim()) ||
    typeof phone_number !== "string" || !/^\d{10,15}$/.test(phone_number.trim()) ||
    !["HOME", "WORK", "OTHER"].includes(address_type)
  ) {
    return false;
  }

  if (is_default !== undefined && typeof is_default !== "boolean") {
    return false;
  }

  if (
    body.last_name !== undefined &&
    body.last_name !== null &&
    typeof body.last_name !== "string"
  ) {
    return false;
  }

  return true;
};

exports.createAddress = async (req, res) => {
  const { user_id } = req.params;

  const {
    first_name,
    last_name,
    address,
    city,
    state,
    pincode,
    phone_number,
    address_type = "HOME",
    is_default = false
  } = req.body || {};

  let client;

  try {
    if (!isValidId(user_id)) {
      return res.status(400).json({
        statusCode: 400,
        message: "Valid user ID is required"
      });
    }

    if (!validateAddress(req.body || {})) {
      return res.status(400).json({
        statusCode: 400,
        message: "Please provide valid address details"
      });
    }

    client = await pool.connect();

    await client.query("BEGIN");

    const existingUser = await client.query(
      "SELECT user_id FROM public.tbl_users WHERE user_id = $1 FOR UPDATE",
      [user_id]
    );

    if (existingUser.rows.length === 0) {
      await client.query("ROLLBACK");

      return res.status(404).json({
        statusCode: 404,
        message: `User with ID ${user_id} not found`
      });
    }

    const existingAddress = await client.query(
      `SELECT address_id
       FROM public.tbl_user_addresses
       WHERE user_id = $1
       LIMIT 1`,
      [user_id]
    );

    const makeDefault = is_default || existingAddress.rows.length === 0;

    if (makeDefault) {
      await client.query(
        `UPDATE public.tbl_user_addresses
                 SET is_default = FALSE
                 WHERE user_id = $1`,
        [user_id]
      );
    }

    const result = await client.query(
      `INSERT INTO public.tbl_user_addresses
            (user_id, first_name, last_name, address, city, state, pincode,
             phone_number, address_type, is_default)
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
            RETURNING ${addressFields}`,
      [
        user_id,
        first_name.trim(),
        last_name?.trim() || null,
        address.trim(),
        city.trim(),
        state.trim(),
        pincode.trim(),
        phone_number.trim(),
        address_type,
        makeDefault
      ]
    );

    await client.query("COMMIT");

    return res.status(201).json({
      statusCode: 201,
      message: "Address added successfully",
      data: result.rows[0]
    });

  } catch (error) {
    if (client) await client.query("ROLLBACK");

    console.error("Create address error:", error);

    return res.status(500).json({
      statusCode: 500,
      message: "Internal server error"
    });
  } finally {
    client?.release();
  }
};

exports.getAddresses = async (req, res) => {
  try {
    const { user_id } = req.params;

    if (!isValidId(user_id)) {
      return res.status(400).json({
        statusCode: 400,
        message: "Valid user ID is required"
      });
    }

    const result = await pool.query(
      `SELECT ${addressFields}
       FROM public.tbl_user_addresses
       WHERE user_id = $1
       ORDER BY is_default DESC, created_at DESC`,
      [user_id]
    );

    return res.status(200).json({
      statusCode: 200,
      message: "Addresses fetched successfully",
      data: result.rows
    });

  } catch (error) {
    console.error("Get addresses error:", error);

    return res.status(500).json({
      statusCode: 500,
      message: "Internal server error"
    });
  }
};

exports.getAddressById = async (req, res) => {
  try {
    const { user_id, address_id } = req.params;

    if (!isValidId(user_id) || !isValidId(address_id)) {
      return res.status(400).json({
        statusCode: 400,
        message: "Valid user ID and address ID are required"
      });
    }

    const result = await pool.query(
      `SELECT ${addressFields}
             FROM public.tbl_user_addresses
             WHERE address_id = $1 AND user_id = $2`,
      [address_id, user_id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({
        statusCode: 404,
        message: `Address with ID ${address_id} not found`
      });
    }

    return res.status(200).json({
      statusCode: 200,
      message: "Address fetched successfully",
      data: result.rows[0]
    });

  } catch (error) {
    console.error("Get address error:", error);

    return res.status(500).json({
      statusCode: 500,
      message: "Internal server error"
    });
  }
};

exports.updateAddress = async (req, res) => {
  const { user_id, address_id } = req.params;

  const {
    first_name,
    last_name,
    address,
    city,
    state,
    pincode,
    phone_number,
    address_type = "HOME",
    is_default
  } = req.body || {};

  let client;

  try {
    if (!isValidId(user_id) || !isValidId(address_id)) {
      return res.status(400).json({
        statusCode: 400,
        message: "Valid user ID and address ID are required"
      });
    }

    if (!validateAddress(req.body || {})) {
      return res.status(400).json({
        statusCode: 400,
        message: "Please provide valid address details"
      });
    }

    client = await pool.connect();

    await client.query("BEGIN");

    const existingAddress = await client.query(
      `SELECT address_id, is_default
             FROM public.tbl_user_addresses
             WHERE address_id = $1 AND user_id = $2
             FOR UPDATE`,
      [address_id, user_id]
    );

    if (existingAddress.rows.length === 0) {
      await client.query("ROLLBACK");

      return res.status(404).json({
        statusCode: 404,
        message: `Address with ID ${address_id} not found`
      });
    }

    const makeDefault = is_default === undefined
      ? existingAddress.rows[0].is_default
      : is_default;

    if (makeDefault) {
      await client.query(
        `UPDATE public.tbl_user_addresses
                 SET is_default = FALSE
                 WHERE user_id = $1`,
        [user_id]
      );
    }

    const result = await client.query(
      `UPDATE public.tbl_user_addresses
             SET first_name = $1,
                 last_name = $2,
                 address = $3,
                 city = $4,
                 state = $5,
                 pincode = $6,
                 phone_number = $7,
                 address_type = $8,
                 is_default = $9,
                 updated_at = CURRENT_TIMESTAMP
             WHERE address_id = $10 AND user_id = $11
             RETURNING ${addressFields}`,
      [
        first_name.trim(),
        last_name?.trim() || null,
        address.trim(),
        city.trim(),
        state.trim(),
        pincode.trim(),
        phone_number.trim(),
        address_type,
        makeDefault,
        address_id,
        user_id
      ]
    );

    await client.query("COMMIT");

    return res.status(200).json({
      statusCode: 200,
      message: "Address updated successfully",
      data: result.rows[0]
    });

  } catch (error) {
    if (client) await client.query("ROLLBACK");

    console.error("Update address error:", error);

    return res.status(500).json({
      statusCode: 500,
      message: "Internal server error"
    });
  } finally {
    client?.release();
  }
};

exports.deleteAddress = async (req, res) => {
  let client;

  try {
    const { user_id, address_id } = req.params;

    if (!isValidId(user_id) || !isValidId(address_id)) {
      return res.status(400).json({
        statusCode: 400,
        message: "Valid user ID and address ID are required"
      });
    }

    client = await pool.connect();

    await client.query("BEGIN");

    await client.query(
      "SELECT user_id FROM public.tbl_users WHERE user_id = $1 FOR UPDATE",
      [user_id]
    );

    const result = await client.query(
      `DELETE FROM public.tbl_user_addresses
             WHERE address_id = $1 AND user_id = $2
             RETURNING address_id, is_default`,
      [address_id, user_id]
    );

    if (result.rows.length === 0) {
      await client.query("ROLLBACK");

      return res.status(404).json({
        statusCode: 404,
        message: `Address with ID ${address_id} not found`
      });
    }

    if (result.rows[0].is_default) {
      const nextAddress = await client.query(
        `SELECT address_id
                 FROM public.tbl_user_addresses
                 WHERE user_id = $1
                 ORDER BY created_at DESC
                 LIMIT 1`,
        [user_id]
      );

      if (nextAddress.rows.length > 0) {
        await client.query(
          `UPDATE public.tbl_user_addresses
                     SET is_default = TRUE,
                         updated_at = CURRENT_TIMESTAMP
                     WHERE address_id = $1`,
          [nextAddress.rows[0].address_id]
        );
      }
    }

    await client.query("COMMIT");

    return res.status(200).json({
      statusCode: 200,
      message: "Address deleted successfully"
    });

  } catch (error) {
    if (client) await client.query("ROLLBACK");

    console.error("Delete address error:", error);

    return res.status(500).json({
      statusCode: 500,
      message: "Internal server error"
    });
  } finally {
    client?.release();
  }
};

exports.setDefaultAddress = async (req, res) => {
  let client;

  try {
    const { user_id, address_id } = req.params;

    if (!isValidId(user_id) || !isValidId(address_id)) {
      return res.status(400).json({
        statusCode: 400,
        message: "Valid user ID and address ID are required"
      });
    }

    client = await pool.connect();

    await client.query("BEGIN");

    const existingAddress = await client.query(
      `SELECT address_id
             FROM public.tbl_user_addresses
             WHERE address_id = $1 AND user_id = $2
             FOR UPDATE`,
      [address_id, user_id]
    );

    if (existingAddress.rows.length === 0) {
      await client.query("ROLLBACK");

      return res.status(404).json({
        statusCode: 404,
        message: `Address with ID ${address_id} not found`
      });
    }

    await client.query(
      `UPDATE public.tbl_user_addresses
             SET is_default = FALSE
             WHERE user_id = $1`,
      [user_id]
    );

    const result = await client.query(
      `UPDATE public.tbl_user_addresses
             SET is_default = TRUE,
                 updated_at = CURRENT_TIMESTAMP
             WHERE address_id = $1 AND user_id = $2
             RETURNING ${addressFields}`,
      [address_id, user_id]
    );

    await client.query("COMMIT");

    return res.status(200).json({
      statusCode: 200,
      message: "Default address updated successfully",
      data: result.rows[0]
    });

  } catch (error) {
    if (client) await client.query("ROLLBACK");

    console.error("Set default address error:", error);

    return res.status(500).json({
      statusCode: 500,
      message: "Internal server error"
    });
  } finally {
    client?.release();
  }
};
