const router = require('express').Router();
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const rateLimit = require('express-rate-limit');
const { authenticator } = require('otplib');
const QRCode = require('qrcode');
const pool = require('../db');
const hosxp = require('../hosxpDb');
const cfg = require('../config');
const auth = require('../middleware/auth');
const access = require('../services/access');

authenticator.options = { window: 1, step: 30, digits: 6 }; // ยอมให้นาฬิกาคลาดเคลื่อน ±30 วินาที
let mfaReady = false;

// ---------- เข้ารหัส secret ของ 2FA (AES-256-GCM) ----------
const KEY = crypto.createHash('sha256').update(cfg.totpKey).digest();
const enc = (text) => {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', KEY, iv);
  const body = Buffer.concat([c.update(text, 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]).toString('base64');
};
const dec = (b64) => {
  const b = Buffer.from(b64, 'base64');
  const d = crypto.createDecipheriv('aes-256-gcm', KEY, b.subarray(0, 12));
  d.setAuthTag(b.subarray(12, 28));
  return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8');
};

async function initMfa() {
  try { // ถ้ามีตารางอยู่แล้ว (ผู้ดูแล DB สร้างไว้ให้) ใช้ได้เลยโดยไม่ต้องมีสิทธิ์ CREATE
    await pool.query('SELECT loginname FROM report_2fa LIMIT 1');
    mfaReady = true;
    return;
  } catch (e) { if (e.code !== 'ER_NO_SUCH_TABLE') console.warn('[2fa] ตรวจตาราง report_2fa:', e.message); }
  try {
    await pool.query(`CREATE TABLE IF NOT EXISTS report_2fa (
      loginname VARCHAR(100) NOT NULL PRIMARY KEY,
      secret_enc VARCHAR(255) NOT NULL,
      enabled TINYINT(1) NOT NULL DEFAULT 0,
      last_step BIGINT NOT NULL DEFAULT 0,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
    mfaReady = true;
  } catch (e) {
    console.error('[2fa] สร้างตาราง report_2fa ไม่ได้ — ให้ผู้ดูแล DB สร้างตารางตาม README หัวข้อ “สิทธิ์ฐานข้อมูล” แล้วรีสตาร์ท:', e.message);
  }
}

// ---------- ตรวจรหัสผ่านกับ opduser ของ HOSxP ----------
const md5 = (s) => crypto.createHash('md5').update(s, 'utf8').digest('hex');
const safeEq = (a, b) => {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

async function findUser(loginname) {
  const cols = [...new Set(['loginname', 'name', 'groupname', 'account_disable', ...cfg.passCols])];
  const [rows] = await hosxp.query(`SELECT ${cols.join(', ')} FROM opduser WHERE loginname = ? LIMIT 1`, [loginname]);
  return rows[0];
}

function passwordOk(row, password) {
  const hash = md5(password);
  return cfg.passCols.some((col) => {
    const v = String(row[col] ?? '').trim();
    if (!v) return false;
    if (safeEq(v.toLowerCase(), hash)) return true;
    return cfg.allowPlain && safeEq(v, password);
  });
}

const isAllowed = (row) => {
  if (!cfg.allowedLogins.length && !cfg.allowedGroups.length) return true;
  return cfg.allowedLogins.includes(String(row.loginname).toLowerCase()) ||
    cfg.allowedGroups.includes(String(row.groupname || '').toLowerCase());
};

// ---------- token ----------
const accessToken = (user) => auth.sign(user, crypto.randomUUID(), Math.floor(Date.now() / 1000));
const tempToken = (user) => jwt.sign({ typ: 'mfa', ...user }, cfg.jwtSecret, { expiresIn: '5m' });
function readTemp(t) {
  try {
    const p = jwt.verify(String(t || ''), cfg.jwtSecret);
    if (p.typ !== 'mfa') throw new Error();
    return p;
  } catch {
    throw Object.assign(new Error('หมดเวลาหรือไม่ได้ผ่านขั้นตอนรหัสผ่าน กรุณาเข้าสู่ระบบใหม่'), { status: 401 });
  }
}

const get2fa = async (u) => (await pool.query('SELECT * FROM report_2fa WHERE loginname = ?', [u]))[0][0];

// คืนเลขรอบเวลา (time-step) ของรหัสที่ถูกต้อง หรือ null
function matchStep(rec, code) {
  const token = String(code || '').replace(/\s/g, '');
  if (!/^\d{6}$/.test(token)) return null;
  const delta = authenticator.checkDelta(token, dec(rec.secret_enc));
  return delta === null ? null : Math.floor(Date.now() / 30000) + delta;
}

// กัน replay: รหัสรอบเดียวกันใช้ซ้ำไม่ได้
async function consumeStep(loginname, step) {
  const [r] = await pool.query('UPDATE report_2fa SET last_step = ? WHERE loginname = ? AND last_step < ?', [step, loginname, step]);
  return r.affectedRows === 1;
}

const limiter = (max, msg) => rateLimit({ windowMs: 15 * 60 * 1000, max, standardHeaders: true, legacyHeaders: false, message: { message: msg } });
const loginLimiter = limiter(20, 'พยายามเข้าสู่ระบบบ่อยเกินไป กรุณารอ 15 นาที');
const mfaLimiter = limiter(30, 'กรอกรหัสผิดบ่อยเกินไป กรุณารอ 15 นาที');

// ---------- routes ----------
router.post('/login', loginLimiter, async (req, res, next) => {
  try {
    const username = String((req.body || {}).username || '').trim().slice(0, 100);
    const password = String((req.body || {}).password || '');
    const row = username && password ? await findUser(username) : null;
    if (!row || !passwordOk(row, password)) return res.status(401).json({ message: 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง' });
    if (String(row.account_disable || '').toUpperCase() === 'Y') return res.status(403).json({ message: 'บัญชีนี้ถูกระงับการใช้งานใน HOSxP' });
    if (!isAllowed(row)) return res.status(403).json({ message: 'บัญชีนี้ไม่ได้รับสิทธิ์ใช้ระบบรายงาน' });

    const user = {
      username: row.loginname,
      name: String(row.name || row.loginname).trim(),
      role: (await access.getScope({ username: row.loginname })).role,
    };
    console.log(`[auth] ผ่านรหัสผ่าน loginname=${user.username} role=${user.role}`);
    if (!mfaReady) {
      if (cfg.require2fa) return res.status(503).json({ message: 'ระบบ 2FA ยังไม่พร้อมใช้งาน (สร้างตาราง report_2fa ไม่ได้) กรุณาติดต่อผู้ดูแลระบบ' });
      return res.json({ token: accessToken(user), user, idleMinutes: cfg.idleMinutes });
    }
    const rec = await get2fa(user.username);
    if (rec && rec.enabled) return res.json({ step: 'verify', tempToken: tempToken(user) });
    if (cfg.require2fa) return res.json({ step: 'setup', tempToken: tempToken(user) });
    res.json({ token: accessToken(user), user, idleMinutes: cfg.idleMinutes });
  } catch (e) { next(e); }
});

// ขั้นตอนตั้งค่า 2FA ครั้งแรก: สร้าง secret + QR
router.post('/2fa/setup', mfaLimiter, async (req, res, next) => {
  try {
    const t = readTemp(req.body.tempToken);
    const rec = await get2fa(t.username);
    if (rec && rec.enabled) return res.status(400).json({ message: 'บัญชีนี้เปิดใช้ 2FA แล้ว หากเปลี่ยนเครื่องให้ติดต่อผู้ดูแลระบบเพื่อรีเซ็ต' });
    const secret = authenticator.generateSecret();
    await pool.query(
      `INSERT INTO report_2fa (loginname, secret_enc, enabled, last_step) VALUES (?, ?, 0, 0)
       ON DUPLICATE KEY UPDATE secret_enc = VALUES(secret_enc), enabled = 0, last_step = 0`, [t.username, enc(secret)]);
    const uri = authenticator.keyuri(t.username, cfg.totpIssuer, secret);
    res.json({ secret, qr: await QRCode.toDataURL(uri, { margin: 1, width: 220 }) });
  } catch (e) { next(e); }
});

// ยืนยันรหัสครั้งแรกเพื่อเปิดใช้ 2FA
router.post('/2fa/enable', mfaLimiter, async (req, res, next) => {
  try {
    const t = readTemp(req.body.tempToken);
    const rec = await get2fa(t.username);
    if (!rec || rec.enabled) return res.status(400).json({ message: 'ไม่พบการตั้งค่า 2FA ที่รอยืนยัน กรุณาเริ่มใหม่' });
    const step = matchStep(rec, req.body.code);
    if (step === null || !(await consumeStep(t.username, step))) return res.status(401).json({ message: 'รหัสไม่ถูกต้อง ตรวจสอบเวลาในโทรศัพท์แล้วลองใหม่' });
    await pool.query('UPDATE report_2fa SET enabled = 1 WHERE loginname = ?', [t.username]);
    const user = { username: t.username, name: t.name, role: t.role };
    res.json({ token: accessToken(user), user, idleMinutes: cfg.idleMinutes });
  } catch (e) { next(e); }
});

// ยืนยันรหัสตอนเข้าสู่ระบบ
router.post('/2fa/verify', mfaLimiter, async (req, res, next) => {
  try {
    const t = readTemp(req.body.tempToken);
    const rec = await get2fa(t.username);
    if (!rec || !rec.enabled) return res.status(400).json({ message: 'บัญชีนี้ยังไม่ได้ตั้งค่า 2FA' });
    const step = matchStep(rec, req.body.code);
    if (step === null || !(await consumeStep(t.username, step))) return res.status(401).json({ message: 'รหัสไม่ถูกต้องหรือถูกใช้ไปแล้ว รอรหัสใหม่แล้วลองอีกครั้ง' });
    const user = { username: t.username, name: t.name, role: t.role };
    res.json({ token: accessToken(user), user, idleMinutes: cfg.idleMinutes });
  } catch (e) { next(e); }
});

// ผู้ดูแล (ADMIN_LOGINS) รีเซ็ต 2FA ให้ผู้ใช้ที่เปลี่ยนเครื่อง/ทำโทรศัพท์หาย
router.post('/2fa/reset', auth, async (req, res, next) => {
  try {
    if ((await access.getScope(req.user)).role !== 'admin') return res.status(403).json({ message: 'เฉพาะผู้ดูแลระบบเท่านั้น' });
    const loginname = String((req.body || {}).loginname || '').trim();
    if (!loginname) return res.status(400).json({ message: 'ระบุ loginname' });
    const [r] = await pool.query('DELETE FROM report_2fa WHERE loginname = ?', [loginname]);
    res.json({ reset: r.affectedRows > 0 });
  } catch (e) { next(e); }
});

// ต่ออายุเซสชัน (หน้าเว็บเรียกเป็นระยะเมื่อผู้ใช้ยังใช้งานอยู่แต่ไม่ได้เรียกข้อมูล) — token ใหม่ส่งกลับใน header X-Access-Token
router.post('/ping', auth, (req, res) => res.json({ ok: true, idleMinutes: cfg.idleMinutes }));

router.post('/logout', auth, (req, res) => { auth.revoke(req.user); res.json({ ok: true }); });

router.get('/me', auth, async (req, res, next) => {
  try {
    const s = await access.getScope(req.user);
    const names = new Map((await pool.query("SELECT dprtmcode AS c, dprtmname AS n FROM psn_dprtm"))[0].map((x) => [String(x.c), x.n]));
    const nm = (c) => ({ code: c, name: names.get(c) || c });
    res.json({ idleMinutes: cfg.idleMinutes, adminConfigured: await access.adminConfigured(), user: { ...req.user, role: s.role }, scope: { kind: s.kind, all: s.all, isDefault: s.isDefault, depts: s.depts.map(nm), own: s.own.map(nm), found: s.pcodes.length > 0 } });
  } catch (e) { next(e); }
});

module.exports = { router, initMfa };
