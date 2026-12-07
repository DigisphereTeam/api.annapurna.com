const express = require("express");
const { getAllUserMemberships } = require("../Controller/UserMembershipsController");

const userMembershipRoutes = express.Router();

userMembershipRoutes.get("/", getAllUserMemberships);
// userMembershipRoutes.get("/user/:user_id", getMembershipsByUserId);
// userMembershipRoutes.get("/:membership_id", getUserMembershipById);

module.exports = userMembershipRoutes;
