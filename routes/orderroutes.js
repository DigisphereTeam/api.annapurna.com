// const ordercontroller = require('../Controller/orderController');

// const express = require('express');
// const router = express.Router();

// router.post('/addorder', ordercontroller.createOrder);
// router.post('/getorderdetailssuserbyid', ordercontroller.getOrderDetailsByUserId);
// router.get('/getOrders', ordercontroller.getorders);
// router.post('/getorderproducts', ordercontroller.getOrderItems);
// router.post('/updateOrderstatus', ordercontroller.updateOrderStatus);
// router.post('/shippingDetails', ordercontroller.ShippingDetails);
// router.post('/updateShippingDetails', ordercontroller.updateShippingDetails);
// router.post("/create-payment", ordercontroller.createPayment);
// router.post("/razorpay-webhook", ordercontroller.razorpayWebhook);
// router.post("/verify-payment", ordercontroller.verifyPayment);


// module.exports = router


const express = require('express');
const router = express.Router();
const ordercontroller = require('../Controller/orderController');

// Orders
router.post('/getorderdetailssuserbyid', ordercontroller.getOrderDetailsByUserId);
router.get('/getOrders', ordercontroller.getorders);
router.post('/getorderproducts', ordercontroller.getOrderItems);
router.post('/updateOrderstatus', ordercontroller.updateOrderStatus);
router.post('/shippingDetails', ordercontroller.ShippingDetails);
router.post('/updateShippingDetails', ordercontroller.updateShippingDetails);

// Payment
router.post('/create-order', ordercontroller.createOrder);       // 1. frontend: create order + Razorpay order
router.post('/verify-payment', ordercontroller.verifyPayment);   // 2. frontend: after payment success
router.post('/razorpay-webhook', ordercontroller.razorpayWebhook); // 3. Razorpay dashboard webhook URL

module.exports = router;
