const express = require("express");
const { getAllUserMemberships } = require("../Controller/UserMembershipsController");
const authenticateUser = require("../middleware/authMiddleware");
const { getUserBillingHistory } = require("../Controller/membershipPlanController");

const userMembershipRoutes = express.Router();

userMembershipRoutes.get("/", getAllUserMemberships);

userMembershipRoutes.get(
  "/billing-history",
  authenticateUser,
  getUserBillingHistory
);

module.exports = userMembershipRoutes;
