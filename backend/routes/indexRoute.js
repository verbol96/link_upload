const {Router} = require('express')
const router = new Router()
const orderRouter = require('./orderRouter')
const settingsRouter = require('./settingsRouter')
const authRouter = require('./authRouter')
const fileRouter = require('./fileRouter')
const euroPostRouter = require('./euroPostRouter')
const expenseRouter = require('./expenseRouter')
const myFilesRouter = require('./myFilesRouter')
const editorRouter = require('./editorRouter');

router.use('/order', orderRouter)
router.use('/settings', settingsRouter)
router.use('/auth', authRouter)
router.use('/file', fileRouter)
router.use('/ep', euroPostRouter)
router.use('/expense', expenseRouter)
router.use('/my-files', myFilesRouter)
router.use('/editor', editorRouter);

router.use('/wallet', require('./walletRouter'));
router.use('/tennis', require('./tennisRouter'));

module.exports = router
