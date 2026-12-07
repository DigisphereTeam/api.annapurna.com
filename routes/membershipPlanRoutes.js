const express = require("express");
const { createMembershipPlan, getMembershipPlans, getMembershipPlanById, updateMembershipPlan, getMembershipBenefitTypes, addMembershipBenefitType } = require("../Controller/membershipPlanController");
const { getMembershipDashboard, getMembershipMembersByPlan } = require("../Controller/UserMembershipsController");
const membershipPlanRoutes = express.Router();


membershipPlanRoutes.post("/", createMembershipPlan);
membershipPlanRoutes.get("/", getMembershipPlans);

membershipPlanRoutes.get(
  "/membership-benefit-types",
  getMembershipBenefitTypes
);

membershipPlanRoutes.get("/dashboard", getMembershipDashboard);

membershipPlanRoutes.get(
  "/dashboard/members-by-plan",
  getMembershipMembersByPlan
);

membershipPlanRoutes.get("/:id", getMembershipPlanById);
membershipPlanRoutes.patch("/:id", updateMembershipPlan);

membershipPlanRoutes.post(
  "/membership-benefit-types",
  addMembershipBenefitType
);


module.exports = membershipPlanRoutes;
