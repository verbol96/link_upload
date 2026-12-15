const {Router} = require('express')
const router = new Router()
const authController = require('../controllers/authController')
const authMiddleware = require('../middleware/authMiddlware')
const staffMiddleware = require('../middleware/staffMiddleware')
const adminMiddleware = require('../middleware/adminMiddleware')

router.post('/requestSmsCode', authController.requestSmsCode)
router.post('/login', authController.login)
router.get('/logout', authController.logout)
router.get('/refresh', authController.refresh)
router.get('/whoAmI',authMiddleware, authController.whoAmI)
router.get('/getUsers',authMiddleware, staffMiddleware, authController.getUsers)
router.put('/dataChange', authMiddleware, authController.dataChange)
router.put('/users_changeData', authMiddleware, authController.users_changeData)
router.delete('/usersDelete/:id', authMiddleware, adminMiddleware, authController.usersDelete);
router.post('/sendSms', authMiddleware, staffMiddleware, authController.sendSms)
router.post('/setLogUser', authController.setLogUser)
router.get('/getLogUser', authMiddleware, adminMiddleware, authController.getLogUser)
router.delete('/deleteOldLogs', authMiddleware, adminMiddleware, authController.deleteOldLogs)
router.delete('/deleteLogSession/:sessionId', authMiddleware, adminMiddleware, authController.deleteLogSession)
router.delete('/deleteAllLogs', authMiddleware, adminMiddleware, authController.deleteAllLogs)
router.get('/partners', authMiddleware, adminMiddleware, authController.partners)
router.get('/clients', authMiddleware, staffMiddleware, authController.clients)
router.get('/updateUsers', authMiddleware, adminMiddleware, authController.updateUsers)
router.put('/clientUpdate/:id', authMiddleware, staffMiddleware, authController.clientUpdate)
router.get('/clientsToLowerCase', authMiddleware, adminMiddleware, authController.clientsToLowerCase)



module.exports = router