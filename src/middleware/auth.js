const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const cfg = require('../config');

// เซสชันที่ออกจากระบบแล้ว (sid -> เวลาที่เลิกจำ) เก็บในหน่วยความจำ
const revoked = new Map();
function revoke(payload) {
  const now = Date.now();
  for (const [k, exp] of revoked) if (exp < now) revoked.delete(k);
  if (payload.sid) revoked.set(payload.sid, now + (cfg.tokenTtlSec + 120) * 1000);
}

const sign = (user, sid, sat) =>
  jwt.sign({ typ: 'access', sid, sat, ...user }, cfg.jwtSecret, { expiresIn: cfg.tokenTtlSec, jwtid: crypto.randomUUID() });

/*
 * Idle timeout แบบ sliding: token มีอายุสั้น (= เวลา idle + เผื่อเล็กน้อย) และถูกต่ออายุอัตโนมัติ
 * ทุกครั้งที่มีการเรียก API (ส่งกลับทาง header X-Access-Token) ถ้าไม่มีการใช้งานเกินกำหนด token จะหมดอายุเอง
 * เซสชันรวมไม่เกิน JWT_EXPIRES แม้ใช้งานต่อเนื่อง
 */
function auth(req, res, next) {
  const h = req.headers.authorization || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : null;
  if (!token) return res.status(401).json({ code: 'AUTH', message: 'กรุณาเข้าสู่ระบบ' });
  let p;
  try { p = jwt.verify(token, cfg.jwtSecret); }
  catch (e) {
    return e.name === 'TokenExpiredError'
      ? res.status(401).json({ code: 'IDLE', message: `ไม่มีการใช้งานเกิน ${cfg.idleMinutes} นาที ระบบออกจากระบบอัตโนมัติ กรุณาเข้าสู่ระบบใหม่` })
      : res.status(401).json({ code: 'AUTH', message: 'เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่' });
  }
  const sid = p.sid || p.jti, sat = p.sat || p.iat;
  if (p.typ !== 'access' || revoked.has(sid)) return res.status(401).json({ code: 'AUTH', message: 'เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่' }); // token ชั่วคราวของ 2FA ใช้เรียก API รายงานไม่ได้
  const now = Math.floor(Date.now() / 1000);
  if (now - p.iat >= cfg.refreshAfterSec && now - sat < cfg.maxSessionSec) {
    const { typ, sid: _s, sat: _t, iat, exp, jti, ...user } = p;
    res.set('X-Access-Token', sign(user, sid, sat));
  }
  req.user = { ...p, sid, sat };
  next();
}
auth.revoke = revoke;
auth.sign = sign;
module.exports = auth;
