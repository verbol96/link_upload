const {Router} = require('express')
const router = new Router()
const settingsController = require('../controllers/settingsController')
const authMiddleware = require('../middleware/authMiddlware')
const staffMiddleware = require('../middleware/staffMiddleware');
const adminMiddleware = require('../middleware/adminMiddleware')

router.post('/add',  authMiddleware, adminMiddleware, settingsController.add)
router.get('/getAll', settingsController.getAll)
router.get('/magnet-prompt', settingsController.getMagnetPrompt)
router.put('/magnet-prompt', authMiddleware, adminMiddleware, settingsController.setMagnetPrompt)
router.put('/update', authMiddleware, adminMiddleware, settingsController.update)
router.delete('/delete/:id', authMiddleware, adminMiddleware, settingsController.delete)
router.get('/getCopyBD', authMiddleware, adminMiddleware, settingsController.getCopyBD)
router.post('/setCopyDB', authMiddleware, adminMiddleware, settingsController.setCopyDB)
router.get('/getSettingEditor', authMiddleware, staffMiddleware, settingsController.getSettingEditor)
router.put('/changeSettingEditor', authMiddleware, staffMiddleware, settingsController.changeSettingEditor)
router.delete('/deleteSettingEditor/:name', authMiddleware, staffMiddleware, settingsController.deleteSettingEditor)
router.post('/changePriceDel',  authMiddleware, adminMiddleware, settingsController.changePriceDel)

router.put('/saveFormat', authMiddleware, staffMiddleware, settingsController.saveFormat)
router.delete('/deleteFormat/:id', authMiddleware, staffMiddleware, settingsController.deleteFormat)

module.exports = router
