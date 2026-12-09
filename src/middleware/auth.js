const jwt = require('jsonwebtoken');
const { jwtSecret } = require('../config');

module.exports = function auth(req, res, next) {
  const h = req.headers.authorization || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : null;
  if (!token) return res.status(401).json({ message: 'กรุณาเข้าสู่ระบบ' });
  try {
    const p = jwt.verify(token, jwtSecret);
    if (p.typ !== 'access') throw new Error('wrong token type'); // token ชั่วคราวของขั้นตอน 2FA ใช้เรียก API รายงานไม่ได้
    req.user = p;
    next();
  } catch {
    res.status(401).json({ message: 'เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่' });
  }
};
