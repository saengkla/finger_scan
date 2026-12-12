const router = require('express').Router();
const pool = require('../db');
const hosxp = require('../hosxpDb');
const access = require('../services/access');

async function requireAdmin(req, res, next) {
  try {
    const s = await access.getScope(req.user);
    if (s.role !== 'admin') return res.status(403).json({ message: 'เฉพาะผู้ดูแลระบบเท่านั้น' });
    next();
  } catch (e) { next(e); }
}
const needReady = (req, res, next) => (access.isReady() ? next()
  : res.status(503).json({ message: 'ตารางสิทธิ์ยังไม่พร้อม ให้ผู้ดูแลฐานข้อมูลสร้างตาม README หัวข้อ “สิทธิ์ฐานข้อมูล” แล้วรีสตาร์ทระบบ' }));
const needRules = (req, res, next) => (access.rulesReady() ? next()
  : res.status(503).json({ message: 'ตาราง report_dept_rules ยังไม่พร้อม (ไม่มีตาราง หรือโครงสร้างไม่ตรง) ให้ผู้ดูแลฐานข้อมูลตรวจ/สร้างตาม README หัวข้อ “สิทธิ์ฐานข้อมูล” แล้วรีสตาร์ท — ตรวจด้วย: docker compose exec app node scripts/check-tables.js' }));
router.use(requireAdmin);

const deptMap = async () => {
  const [r] = await pool.query("SELECT dprtmcode AS code, dprtmname AS name FROM psn_dprtm WHERE dprtmname IS NOT NULL AND dprtmname <> '' ORDER BY dprtmname");
  return { list: r.map((x) => ({ code: String(x.code), name: x.name })), map: new Map(r.map((x) => [String(x.code), x.name])) };
};
const namesOf = (codes, map) => codes.map((c) => ({ code: c, name: map.get(c) || c }));
const findUser = async (login) => (await hosxp.query('SELECT loginname, name FROM opduser WHERE loginname = ? LIMIT 1', [login]))[0][0];

// ค้นหาผู้ใช้ HOSxP เพื่อกำหนดสิทธิ์
router.get('/users', async (req, res, next) => {
  try {
    const q = String(req.query.q || '').trim().slice(0, 50);
    if (q.length < 2) return res.json([]);
    const like = `%${q}%`;
    const [rows] = await hosxp.query(
      `SELECT loginname, name, groupname, account_disable FROM opduser
       WHERE loginname LIKE ? OR name LIKE ? ORDER BY loginname LIMIT 20`, [like, like]);
    res.json(rows.map((r) => ({ loginname: r.loginname, name: r.name, groupname: r.groupname, disabled: String(r.account_disable || '').toUpperCase() === 'Y' })));
  } catch (e) { next(e); }
});

router.get('/rules', needReady, async (req, res, next) => {
  try {
    const { list, map } = await deptMap();
    const rules = await access.listRules();
    const logins = rules.map((r) => r.loginname);
    const names = new Map();
    if (logins.length) {
      const [u] = await hosxp.query('SELECT loginname, name FROM opduser WHERE loginname IN (?)', [logins]);
      u.forEach((x) => names.set(String(x.loginname).toLowerCase(), x.name));
    }
    const out = [];
    for (const r of rules) {
      out.push({
        loginname: r.loginname, name: names.get(r.loginname.toLowerCase()) || '', role: r.role, includeOwn: !!r.include_own,
        own: namesOf(await access.ownDepts(r.loginname), map), depts: namesOf(access.codes(r.depts), map), updatedBy: r.updated_by, updatedAt: r.updated_at,
      });
    }
    const cfg = require('../config');
    res.json({ rules: out, departments: list, envAdmins: cfg.adminLogins, envSupervisors: cfg.supervisorLogins });
  } catch (e) { next(e); }
});

router.put('/rules/:loginname', needReady, async (req, res, next) => {
  try {
    const u = await findUser(String(req.params.loginname).trim());
    if (!u) return res.status(404).json({ message: 'ไม่พบผู้ใช้นี้ใน HOSxP (opduser)' });
    const b = req.body || {};
    if (!access.ROLES.includes(b.role)) return res.status(400).json({ message: 'บทบาทไม่ถูกต้อง' });
    const { map } = await deptMap();
    const depts = [...new Set((Array.isArray(b.depts) ? b.depts : []).map(String).filter((c) => map.has(c)))];
    await access.saveRule({ loginname: u.loginname, role: b.role, includeOwn: b.includeOwn !== false, depts, by: req.user.username });
    res.json({ ok: true });
  } catch (e) { next(e); }
});

router.delete('/rules/:loginname', needReady, async (req, res, next) => {
  try { res.json({ deleted: await access.deleteRule(String(req.params.loginname)) }); } catch (e) { next(e); }
});

// ตรวจสอบว่าผู้ใช้คนหนึ่งเห็นข้อมูลหน่วยงานใดบ้าง (ช่วยตรวจว่าระบบหาหน่วยงานของผู้ใช้เจอหรือไม่)
router.get('/effective/:loginname', async (req, res, next) => {
  try {
    const u = await findUser(String(req.params.loginname).trim());
    if (!u) return res.status(404).json({ message: 'ไม่พบผู้ใช้นี้ใน HOSxP (opduser)' });
    const { map } = await deptMap();
    const s = await access.getScope({ username: u.loginname });
    res.json({ loginname: u.loginname, name: u.name, role: s.role, kind: s.kind, isDefault: s.isDefault, pcodes: s.pcodes, all: s.all, own: namesOf(s.own, map), depts: namesOf(s.depts, map), hasRule: !!s.rule });
  } catch (e) { next(e); }
});

// รูปแบบการประเมินตามหน่วยงาน
router.get('/dept-modes', needRules, async (req, res, next) => {
  try {
    const { list } = await deptMap();
    const modes = await access.deptModes();
    res.json(list.map((d) => ({ ...d, mode: modes.get(d.code) || 'shift' })));
  } catch (e) { next(e); }
});
router.put('/dept-modes/:code', needRules, async (req, res, next) => {
  try {
    const { map } = await deptMap();
    const code = String(req.params.code);
    if (!map.has(code)) return res.status(404).json({ message: 'ไม่พบหน่วยงาน' });
    if (!access.MODES.includes((req.body || {}).mode)) return res.status(400).json({ message: 'รูปแบบการประเมินไม่ถูกต้อง' });
    await access.setMode(code, req.body.mode, req.user.username);
    res.json({ ok: true });
  } catch (e) { next(e); }
});

// ---- รูปแบบการประเมินตาม "ตำแหน่ง" (pos:<positioncode>) และ "รายบุคคล" (psn:<pcode>) ----
// ลำดับความสำคัญ: รายบุคคล > ตำแหน่ง > หน่วยงาน > เวร 3 ผลัด (ค่าเริ่มต้น)  ('inherit' = ลบกฎ ให้ใช้ระดับถัดไป)
const cfg = require('../config');
const MODES = ['shift', 'office'];

router.get('/pos-modes', needRules, async (req, res, next) => {
  try {
    const [pos] = await pool.query("SELECT positioncode AS code, positionname AS name FROM psn_position WHERE positionname IS NOT NULL AND positionname <> '' ORDER BY positionname");
    const [cnt] = await pool.query(`SELECT p.positioncode AS code, COUNT(*) AS n FROM p_psn p WHERE ${cfg.activeSql} GROUP BY p.positioncode`);
    const counts = new Map(cnt.map((r) => [String(r.code), Number(r.n)]));
    const modes = await access.deptModes();
    res.json(pos.map((p) => ({ code: String(p.code), name: p.name, staff: counts.get(String(p.code)) || 0, mode: modes.get('pos:' + p.code) || 'inherit' })));
  } catch (e) { next(e); }
});
router.put('/pos-modes/:code', needRules, async (req, res, next) => {
  try {
    const code = String(req.params.code).slice(0, 15), mode = (req.body || {}).mode;
    if (mode === 'inherit') await access.deleteMode('pos:' + code);
    else if (MODES.includes(mode)) await access.setMode('pos:' + code, mode, req.user.username);
    else return res.status(400).json({ message: 'รูปแบบการประเมินไม่ถูกต้อง' });
    res.json({ ok: true });
  } catch (e) { next(e); }
});

// ค้นหาบุคลากร (p_psn) เพื่อกำหนดรูปแบบรายบุคคล
router.get('/staff', async (req, res, next) => {
  try {
    const q = String(req.query.q || '').trim().slice(0, 50);
    if (q.length < 2) return res.json([]);
    const like = `%${q}%`;
    const [rows] = await pool.query(
      `SELECT p.pcode, CONCAT(IFNULL(p.pname,''), IFNULL(p.fname,''), ' ', IFNULL(p.lname,'')) AS full_name, p.dprtmcode, p.positioncode
       FROM p_psn p WHERE (p.pcode LIKE ? OR p.fname LIKE ? OR p.lname LIKE ?) AND ${cfg.activeSql} ORDER BY p.pcode LIMIT 20`, [like, like, like]);
    const { map } = await deptMap();
    const [pos] = await pool.query('SELECT positioncode AS c, positionname AS n FROM psn_position');
    const pm = new Map(pos.map((x) => [String(x.c), x.n]));
    res.json(rows.map((r) => ({ pcode: r.pcode, name: r.full_name.trim(), dept: map.get(String(r.dprtmcode)) || '-', position: pm.get(String(r.positioncode)) || '-' })));
  } catch (e) { next(e); }
});

router.get('/person-modes', needRules, async (req, res, next) => {
  try {
    const modes = await access.deptModes();
    const items = [...modes].filter(([k]) => k.startsWith('psn:')).map(([k, mode]) => ({ pcode: k.slice(4), mode }));
    if (!items.length) return res.json([]);
    const [rows] = await pool.query(
      `SELECT p.pcode, CONCAT(IFNULL(p.pname,''), IFNULL(p.fname,''), ' ', IFNULL(p.lname,'')) AS full_name, p.dprtmcode, p.positioncode
       FROM p_psn p WHERE p.pcode IN (?)`, [items.map((i) => i.pcode)]);
    const { map } = await deptMap();
    const [pos] = await pool.query('SELECT positioncode AS c, positionname AS n FROM psn_position');
    const pm = new Map(pos.map((x) => [String(x.c), x.n]));
    const info = new Map(rows.map((r) => [String(r.pcode).trim(), r]));
    res.json(items.map((i) => {
      const r = info.get(i.pcode);
      return { pcode: i.pcode, mode: i.mode, name: r ? r.full_name.trim() : '(ไม่พบบุคลากร)', dept: r ? map.get(String(r.dprtmcode)) || '-' : '-', position: r ? pm.get(String(r.positioncode)) || '-' : '-' };
    }).sort((a, b) => a.pcode.localeCompare(b.pcode)));
  } catch (e) { next(e); }
});
router.put('/person-modes/:pcode', needRules, async (req, res, next) => {
  try {
    const pcode = String(req.params.pcode).trim().slice(0, 16), mode = (req.body || {}).mode;
    const [[p]] = await pool.query('SELECT pcode FROM p_psn WHERE pcode = ? LIMIT 1', [pcode]);
    if (!p) return res.status(404).json({ message: 'ไม่พบบุคลากรรหัสนี้' });
    if (mode === 'inherit') await access.deleteMode('psn:' + pcode);
    else if (MODES.includes(mode)) await access.setMode('psn:' + pcode, mode, req.user.username);
    else return res.status(400).json({ message: 'รูปแบบการประเมินไม่ถูกต้อง' });
    res.json({ ok: true });
  } catch (e) { next(e); }
});

module.exports = router;
