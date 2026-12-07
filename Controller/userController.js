const pool = require('../db/db');
const jwt = require("jsonwebtoken");
const bcrypt = require("bcryptjs");
const sendErrorResponse = require('../utils/sendErrorResponse.js');
const { sendforgotpasswordOtpMail } = require("../utils/mailConfig");


exports.userRegister = async (req, res) => {
    const {
        first_name,
        last_name,
        email,
        phone_number,
        password,
        confirm_password,
        city,
        pincode
    } = req.body || {};

    try {
        if (!email || !password) {
            return res.status(400).json({
                statusCode: 400,
                message: "Email and password are required"
            });
        }

        if (password !== confirm_password) {
            return res.status(400).json({
                statusCode: 400,
                message: "Password and Confirm Password must be the same"
            });
        }

        const existUser = await pool.query(
            "SELECT * FROM public.tbl_users WHERE email = $1",
            [email]
        );

        if (existUser.rows.length > 0) {
            return res.status(400).json({
                statusCode: 400,
                message: "Email already exists"
            });
        }

        const hashedPassword = await bcrypt.hash(password, 10);

        const user = await pool.query(
            `INSERT INTO public.tbl_users
            (first_name, last_name, email, phone_number, password, confirm_password, city, pincode)
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
            RETURNING user_id, first_name, last_name, email, phone_number, city, pincode`,
            [
                first_name,
                last_name,
                email,
                phone_number,
                hashedPassword,
                hashedPassword,
                city || null,
                pincode || null
            ]
        );

        return res.status(201).json({
            statusCode: 201,
            message: "User Added Successfully",
            user: user.rows[0]
        });

    } catch (error) {
        return res.status(500).json({
            statusCode: 500,
            message: error.message || "Internal server error"
        });
    }
};

exports.userSignin = async (req, res) => {
    const { email, password } = req.body;

    if (!email || !password) {
        return res.status(400).json({
            statusCode: 400,
            message: "Email and password are required"
        });
    }

    try {
        const result = await pool.query(
            `SELECT user_id, email, password, first_name, last_name
             FROM tbl_users
             WHERE email = $1`,
            [email.trim().toLowerCase()]
        );

        if (result.rows.length === 0) {
            return res.status(401).json({
                statusCode: 401,
                message: "Invalid credentials"
            });
        }

        const user = result.rows[0];

        const isMatch = await bcrypt.compare(
            password,
            user.password
        );

        if (!isMatch) {
            return res.status(401).json({
                statusCode: 401,
                message: "Invalid credentials"
            });
        }

        const token = jwt.sign(
            {
                user_id: user.user_id,
                role: 'USER'
            },
            process.env.JWT_SECRET,
            {
                expiresIn: "7d"
            }
        );

        return res.status(200).json({
            statusCode: 200,
            message: "Login Successful",
            data: {
                token,
                user: {
                    user_id: user.user_id,
                    email: user.email,
                    first_name: user.first_name,
                    last_name: user.last_name
                }
            }
        });
    } catch (error) {
        console.error("Error during login:", error);

        return res.status(500).json({
            statusCode: 500,
            message: "Internal Server Error"
        });
    }
};

exports.forgotPassword = async (req, res) => {
    try {
        const { email } = req.body;
        if (!email) {
            return sendErrorResponse(res, 400, "Email is required")
        }

        const user = await pool.query(
            "SELECT user_id , email FROM tbl_users WHERE email = $1",
            [email]
        );

        if (user.rows.length === 0) {
            return res.status(404).json({
                statusCode: 404,
                message: "User not found"
            });
        }

        const otp = Math.floor(100000 + Math.random() * 900000).toString();

        await pool.query(
            `UPDATE tbl_users
             SET otp = $1,
                 otp_expiry = NOW() + INTERVAL '5 minutes'
             WHERE email = $2`,
            [otp, email]
        );

        sendforgotpasswordOtpMail(email, otp).catch((error) => { console.log(error) });

        return res.status(200).json({
            statusCode: 200,
            message: "OTP sent successfully",
            data: user.rows[0]

        });

    } catch (error) {
        return res.status(500).json({
            statusCode: 500,
            message: error.message || "Internal Server Error"
        });
    }
};


exports.verifyForgotPasswordOtp = async (req, res) => {
    try {
        const { email, otp } = req.body;

        if (!email || !otp) {
            return sendErrorResponse(res, 400, "Email and otp are required")
        }

        const result = await pool.query(
            `SELECT user_id ,  email
             FROM tbl_users
             WHERE email = $1
             AND otp = $2
             AND otp_expiry > NOW()`,
            [email, otp]
        );

        if (result.rows.length === 0) {
            return res.status(400).json({
                statusCode: 400,
                message: "Invalid or expired OTP"
            });
        }

        return res.status(200).json({
            statusCode: 200,
            message: "OTP verified successfully",
            data: result.rows[0]
        });

    } catch (error) {
        return res.status(500).json({
            statusCode: 500,
            message: error.message || "Internal Server Error"
        });
    }
};

exports.resetPassword = async (req, res) => {
    try {
        const { email, password, confirm_password } = req.body;

        if (password !== confirm_password) {
            return res.status(400).json({
                statusCode: 400,
                message: "Passwords do not match"
            });
        }

        const hashedPassword = await bcrypt.hash(password, 10);

        await pool.query(
            `UPDATE tbl_users
             SET password = $1,
                 otp = NULL,
                 otp_expiry = NULL
             WHERE email = $2`,
            [hashedPassword, email]
        );

        return res.status(200).json({
            statusCode: 200,
            message: "Password reset successfully"
        });

    } catch (error) {
        return res.status(500).json({
            statusCode: 500,
            message: error.message || "Internal Server Error"
        });
    }
};


exports.getallusers = async (req, res) => {
    try {
        const alluser = await pool.query(`
            SELECT  user_id , first_name , last_name, email,phone_number,street,city,state,pincode
            FROM tbl_users
            ORDER BY user_id DESC
            `);
        res.status(200).json({
            statusCode: 200,
            message: 'User Fetched Sucessfully',
            users: alluser.rows,
        })
    } catch (err) {
        res.status(500).json({ message: 'Internal Server error' })
    }
}

exports.getuserByid = async (req, res) => {
    try {
        const { user_id } = req.body;

        const userid = await pool.query(
            "SELECT * FROM tbl_users WHERE user_id=$1",
            [user_id]
        );

        if (userid.rows.length === 0) {
            return res.status(404).json({
                statusCode: 404,
                message: "user not found"
            })
        }
        res.status(200).json({
            statusCode: 200,
            message: 'User fectched sucessfully',
            user: userid.rows[0]
        })
    } catch (error) {
        res.status(500).json({
            statusCode: 500,
            message: error.message || 'internal Server error'
        })
    }
}


exports.updateUser = async (req, res) => {
    try {
        const { user_id, first_name, last_name, phone_number, street, city, state, pincode } = req.body
        const fileds = [];
        const values = [];
        let index = 1;

        if (first_name) {
            fileds.push(`"first_name"=$${index++}`);
            values.push(first_name)
        }
        if (last_name) {
            fileds.push(`"last_name"=$${index++}`);
            values.push(last_name)
        }
        if (phone_number) {
            fileds.push(`"phone_number"=$${index++}`)
            values.push(phone_number)
        }
        if (street) {
            fileds.push(`"street"=$${index++}`)
            values.push(street)
        }
        if (city) {
            fileds.push(`"city"=$${index++}`)
            values.push(city)
        }
        if (state) {
            fileds.push(`"state"=$${index++}`)
            values.push(state)
        }
        if (pincode) {
            fileds.push(`"pincode"=$${index++}`)
            values.push(pincode)
        }
        values.push(user_id);
        if (fileds.length === 0) {
            return res.status(400).json({
                statusCode: 400,
                message: 'No fileds provided to update'
            })
        }
        const query = `
    UPDATE tbl_users
    SET ${fileds.join(', ')}
    WHERE "user_id"=$${index++}
    RETURNING *`
        const result = await pool.query(query, values);
        if (result.rowCount === 0) {
            return res.status(404).json({
                statusCode: 404,
                message: 'User Not Found'

            })
        }
        res.status(200).json({
            statusCode: 200,
            message: 'User Updated Sucesfully',
            user: result.rows[0],

        })
    } catch (error) {
        res.status(500).json({  // ✅ Fixed typo: staus → status
            statusCode: 500,
            message: 'Internal Server Error',
        });
    }
}

exports.changePassword = async (req, res) => {
    try {
        const { id: user_id } = req.params;
        if (!user_id) {
            return sendErrorResponse(res, 400, "User id is required");
        }
        if (!Number.isInteger(Number(user_id)) || Number(user_id) <= 0) {
            return sendErrorResponse(res, 400, "Invalid user id");
        }
        const { old_password, new_password, confirm_new_password } = req.body;

        if (!old_password || !new_password || !confirm_new_password) {
            return res.status(400).json({
                statusCode: 400,
                message: "old_password, new_password and confirm_new_password are required",
            });
        }

        if (new_password !== confirm_new_password) {
            return res.status(400).json({
                statusCode: 400,
                message: "New password and Confirm new password must be the same"
            });
        }

        const userResult = await pool.query(`
            SELECT user_id, password
            FROM tbl_users
            WHERE user_id = $1`,
            [user_id]
        );

        if (userResult.rows.length === 0) {
            return res.status(404).json({
                statusCode: 404,
                message: "User not found",
            });
        }

        const user = userResult.rows[0];

        const isMatch = await bcrypt.compare(
            old_password,
            user.password
        );

        if (!isMatch) {
            return res.status(400).json({
                statusCode: 400,
                message: "Old password is incorrect",
            });
        }

        const isSamePassword = await bcrypt.compare(
            new_password,
            user.password
        );

        if (isSamePassword) {
            return res.status(400).json({
                statusCode: 400,
                message: "New password must be different from old password",
            });
        }

        const hashedPassword = await bcrypt.hash(new_password, 10);

        await pool.query(`
            UPDATE tbl_users
            SET password = $1,
            confirm_password = $1
            WHERE user_id = $2`,
            [hashedPassword, user_id]
        );

        return res.status(200).json({
            statusCode: 200,
            message: "Password changed successfully",
        });
    } catch (error) {
        console.error("Change Password Error:", error);
        return res.status(500).json({
            statusCode: 500,
            message: error.message || "Internal server error",
        });
    }
};