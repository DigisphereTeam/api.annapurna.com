const express = require("express");
const { getAllUserMemberships, getMemberMembershipDetails, getMyMembershipDetails, activateFreePlan, getCurrentMembershipPlan } = require("../Controller/UserMembershipsController");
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

userMembershipRoutes.get("/current-plan", authenticateUser, getCurrentMembershipPlan);

userMembershipRoutes.post(
  "/activate-free-plan",
  authenticateUser,
  activateFreePlan
);

module.exports = userMembershipRoutes;
