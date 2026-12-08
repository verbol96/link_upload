const {Router} = require('express')
const router = new Router()
const fileController = require('../controllers/fileController')

const authMiddleware = require('../middleware/authMiddlware')
const staffMiddleware = require('../middleware/staffMiddleware')
const adminMiddleware = require('../middleware/adminMiddleware')

router.use(authMiddleware)

router.post('', fileController.createDir)
router.post('/upload', fileController.uploadFiles)
router.get('', staffMiddleware, fileController.getFiles)
router.get('/getFilesAll', staffMiddleware, fileController.getFilesAll)
router.delete('', staffMiddleware, fileController.deleteFile)
router.delete('/all', adminMiddleware, fileController.deleteFileAll)
router.get('/download', staffMiddleware, fileController.downloadFile)
router.get('/download-parts', staffMiddleware, fileController.getDownloadParts)
router.patch('/:id/download-status', staffMiddleware, fileController.setDownloadStatus)

router.get('/thumb', fileController.displayFile)
router.post('/getFilesPhotosId', fileController.getFilesPhotosId)


module.exports = router