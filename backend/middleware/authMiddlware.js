const { User } = require('../models/models');
const jwt = require('jsonwebtoken') 

module.exports  = async (req,res,next) =>{
    const authorizationHeader = req.headers.authorization;
    
    if (typeof authorizationHeader !== 'string' || !/^Bearer \S+$/i.test(authorizationHeader)) {
        return res.status(401).json('error')
    }
    const token = authorizationHeader.split(' ')[1]
    
    try {
        const data = jwt.verify(token, process.env.ACCESS_KEY, { algorithms: ['HS256'] })
        if (!data || typeof data.id !== 'string' || typeof data.phone !== 'string') {
            return res.status(401).json('error')
        }
        req.user = data
    } catch (error) {
        console.log('error token in middleware')
        return res.status(401).json('error')
    }
    
    try {
        const account = await User.findByPk(req.user.id, { attributes: ['id', 'phone', 'role'] });
        if (!account || account.phone !== req.user.phone) return res.status(401).json('error');
        req.account = account;
    } catch (error) {
        return res.status(503).json({ message: 'Не удалось проверить авторизацию' });
    }
    return next()
}
