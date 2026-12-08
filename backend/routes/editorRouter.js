const { Router } = require('express');
const router = Router();

const editorController = require('../controllers/editorController');
const authMiddleware = require('../middleware/authMiddlware');
const staffMiddleware = require('../middleware/staffMiddleware');

router.use(authMiddleware, staffMiddleware);

// Анализ и кадрирование

router.post('/analyze', editorController.analyze);
router.post('/smartCrop', editorController.smartCrop);
router.post('/render', editorController.render);

// Работа с облаком

router.get('/folder', editorController.folder);
router.get('/preview', editorController.preview);

router.post('/analyzeFile', editorController.analyzeFile);
router.post('/renderFile', editorController.renderFile);

// Работа с заказами

router.get('/order', editorController.order);
router.get('/original', editorController.original);

// Подготовка к печати

router.get('/printLayout', editorController.printLayout);
router.post('/printSheet', editorController.printSheet);
router.post('/printPhoto', editorController.printPhoto);

module.exports = router;
