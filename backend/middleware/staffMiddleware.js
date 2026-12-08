module.exports = (req, res, next) => {
    if (!req.account || !['ADMIN', 'WORKER'].includes(req.account.role)) {
        return res.status(403).json({ message: 'Недостаточно прав' });
    }
    return next();
};
