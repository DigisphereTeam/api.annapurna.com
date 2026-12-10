const ordercontroller = require('../Controller/orderController');

const express = require('express');
const router = express.Router();

router.post('/addorder', ordercontroller.createOrder);
router.post('/getorderdetailssuserbyid', ordercontroller.getOrderDetailsByUserId);
router.get('/getOrders', ordercontroller.getorders);
router.post('/getorderproducts', ordercontroller.getOrderItems);
router.post('/updateOrderstatus', ordercontroller.updateOrderStatus);
router.post('/shippingDetails', ordercontroller.ShippingDetails);
router.post('/updateShippingDetails', ordercontroller.updateShippingDetails);
router.post("/create-payment", ordercontroller.createPayment);
router.post("/razorpay-webhook", ordercontroller.razorpayWebhook);
router.post("/verify-payment", ordercontroller.verifyPayment);


module.exports = router
