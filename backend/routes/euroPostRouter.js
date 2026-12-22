const {Router} = require('express')
const router = new Router()
const euroPostController = require('../controllers/euroPostController')
const authMiddleware = require('../middleware/authMiddlware');
const staffMiddleware = require('../middleware/staffMiddleware');

router.get('/getListOps', authMiddleware, staffMiddleware, euroPostController.getListOps)
router.post('/sendOrder', authMiddleware, staffMiddleware, euroPostController.sendOrder)
router.post('/checkOrder', authMiddleware, staffMiddleware, euroPostController.checkOrder)
router.post('/changeStatusEP', authMiddleware, staffMiddleware, euroPostController.changeStatusEP) //отмечаю оплаченные европочты
router.get('/history', authMiddleware, staffMiddleware, euroPostController.getOrderHistory)
router.get('/my-orders/:id/history', authMiddleware, euroPostController.getClientOrderHistory)
router.get('/label/:number', authMiddleware, staffMiddleware, euroPostController.getLabel);

router.post('/getInvoicesPay', authMiddleware, staffMiddleware, euroPostController.getInvoicesPay)
router.post('/addInvoicesPay', authMiddleware, staffMiddleware, euroPostController.addInvoicesPay)
router.post('/delInvoicesPay', authMiddleware, staffMiddleware, euroPostController.delInvoicesPay)
router.post('/payNotice', euroPostController.payNotice)



module.exports = router
