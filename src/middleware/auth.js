const jwt = require('jsonwebtoken');
const { jwtSecret } = require('../config');

// token ที่ออกจากระบบแล้ว (jti -> เวลาหมดอายุ) เก็บในหน่วยความจำจนกว่า token จะหมดอายุเอง
const revoked = new Map();
function revoke(payload) {
  const now = Date.now();
  for (const [k, exp] of revoked) if (exp < now) revoked.delete(k);
  if (payload.jti) revoked.set(payload.jti, (payload.exp || 0) * 1000);
}

function auth(req, res, next) {
  const h = req.headers.authorization || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : null;
  if (!token) return res.status(401).json({ message: 'กรุณาเข้าสู่ระบบ' });
  try {
    const p = jwt.verify(token, jwtSecret);
    if (p.typ !== 'access') throw new Error('wrong token type'); // token ชั่วคราวของขั้นตอน 2FA ใช้เรียก API รายงานไม่ได้
    if (p.jti && revoked.has(p.jti)) throw new Error('revoked');
    req.user = p;
    next();
  } catch {
    res.status(401).json({ message: 'เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่' });
  }
}
auth.revoke = revoke;
module.exports = auth;
