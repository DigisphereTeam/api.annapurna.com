const express = require("express");
const { getAllUserMemberships, getMemberMembershipDetails, getMyMembershipDetails, activateFreePlan } = require("../Controller/UserMembershipsController");
const authenticateUser = require("../middleware/authMiddleware");
const { getUserBillingHistory } = require("../Controller/membershipPlanController");

const userMembershipRoutes = express.Router();

userMembershipRoutes.get("/", getAllUserMemberships);

userMembershipRoutes.get(
  "/billing-history",
  authenticateUser,
  getUserBillingHistory
);

userMembershipRoutes.get(
  "/:user_id/membership-details",
  getMemberMembershipDetails
);

userMembershipRoutes.get("/my-membership", authenticateUser, getMyMembershipDetails);

userMembershipRoutes.post(
  "/activate-free-plan",
  authenticateUser,
  activateFreePlan
);

module.exports = userMembershipRoutes;
