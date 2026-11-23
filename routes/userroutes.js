const usercontroller = require('../Controller/userController');
const express = require('express');
const { createAddress, getAddresses, getAddressById, updateAddress, deleteAddress, setDefaultAddress } = require('../Controller/userAddressController');
const router = express.Router();

router.post('/userRegister', usercontroller.userRegister);
router.post('/usersignin', usercontroller.userSignin);
router.get('/getallusers', usercontroller.getallusers);
router.post('/getuser', usercontroller.getuserByid);
router.post('/updateUser', usercontroller.updateUser);
router.post('/forgotPassword', usercontroller.forgotPassword);
router.post('/verifyForgotPasswordOtp', usercontroller.verifyForgotPasswordOtp);
router.post('/resetPassword', usercontroller.resetPassword);
router.patch("/:id/password", usercontroller.changePassword)

router.post("/:user_id/addresses", createAddress);
router.get("/:user_id/addresses", getAddresses);
router.get("/:user_id/addresses/:address_id", getAddressById);
router.put("/:user_id/addresses/:address_id", updateAddress);
router.delete("/:user_id/addresses/:address_id", deleteAddress);
router.patch("/:user_id/addresses/:address_id/default", setDefaultAddress);

module.exports = router
