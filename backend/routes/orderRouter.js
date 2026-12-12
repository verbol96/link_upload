const {Router} = require('express')
const router = new Router()
const orderController = require('../controllers/orderController')
const authMiddleware = require('../middleware/authMiddlware')
const adminMiddleware = require('../middleware/adminMiddleware');
const staffMiddleware = require('../middleware/staffMiddleware');
const belpostController = require('../controllers/belpostController');

router.post('/addOrder', authMiddleware, orderController.addOrder)
router.get('/getAll', authMiddleware, staffMiddleware, orderController.getAll)
router.post('/belpost/check', authMiddleware, staffMiddleware, belpostController.check)
router.get('/getAllNewStart', authMiddleware, staffMiddleware, orderController.getAllNewStart)
router.get('/getAllNew', authMiddleware, staffMiddleware, orderController.getAllNew)
router.get('/getAllArchive', authMiddleware, staffMiddleware, orderController.getAllArchive)
router.get('/getAllStat', authMiddleware, adminMiddleware, orderController.getAllStat)
router.put('/updateStatus/:id', authMiddleware, staffMiddleware, orderController.updateStatus)
router.put('/updateOrder/:id', authMiddleware, orderController.updateOrder)
router.put('/toJoinOrder', authMiddleware, staffMiddleware, orderController.toJoinOrder)
router.put('/updateUserAdress/:id', authMiddleware, orderController.updateUserAdress)
router.delete('/deleteOrder/:id', authMiddleware, orderController.deleteOrder)
router.delete('/deleteUser/:id', authMiddleware, adminMiddleware, orderController.deleteUser)
router.post('/getOneUser', authMiddleware, orderController.getOneUser)
router.put('/changeDataOrder/:id', authMiddleware, adminMiddleware, orderController.changeDataOrder)
router.get('/ordersUser/:id', authMiddleware, orderController.ordersUser)
router.put('/changeAboutUser/:id', authMiddleware, staffMiddleware, orderController.changeAboutUser)
router.get('/getMaterialStats', authMiddleware, adminMiddleware, orderController.getMaterialStats);
router.post('/uploadCompleted/:id', authMiddleware, orderController.uploadCompleted)
router.post('/telegramWebhook', orderController.telegramWebhook)
router.put('/markProcessed/:folderId', authMiddleware, staffMiddleware, orderController.markProcessed)

module.exports = router
