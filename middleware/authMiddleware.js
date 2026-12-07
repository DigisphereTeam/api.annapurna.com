const jwt = require("jsonwebtoken");

const authenticateUser = (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;

    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      return res.status(401).json({
        success: false,
        statusCode: 401,
        message: "Authorization token is required"
      });
    }

    const token = authHeader.split(" ")[1];

    if (!token) {
      return res.status(401).json({
        success: false,
        statusCode: 401,
        message: "Authorization token is required"
      });
    }

    const decoded = jwt.verify(
      token,
      process.env.JWT_SECRET
    );

    if (!decoded.user_id || !decoded.role) {
      return res.status(401).json({
        success: false,
        statusCode: 401,
        message: "Invalid authorization token"
      });
    }

    req.user = {
      user_id: decoded.user_id,
      role: decoded.role
    };

    next();
  } catch (error) {
    if (
      error.name === "TokenExpiredError" ||
      error.name === "JsonWebTokenError"
    ) {
      return res.status(401).json({
        success: false,
        statusCode: 401,
        message: "Invalid or expired authorization token"
      });
    }

    console.error("Authentication error:", error);

    return res.status(500).json({
      success: false,
      statusCode: 500,
      message: "Authentication failed"
    });
  }
};

module.exports = authenticateUser;
